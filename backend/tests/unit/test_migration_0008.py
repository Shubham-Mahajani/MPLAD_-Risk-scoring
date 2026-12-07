"""Migration 0008: revision chain, emitted SQL (offline, no database) and backfill semantics on in-memory SQLite."""
import importlib.util
import io
from pathlib import Path

from alembic.migration import MigrationContext
from alembic.operations import Operations
from alembic.script import ScriptDirectory
from alembic.config import Config
from sqlalchemy import create_engine, text

BACKEND = Path(__file__).resolve().parents[2]
MIG = BACKEND / "migrations" / "versions" / "0008_evidence_versions_progress_verification.py"


def _load():
    spec = importlib.util.spec_from_file_location("mig0008", MIG)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _statements(fn_name: str) -> list[str]:
    """Run upgrade()/downgrade() against a PostgreSQL dialect in offline (as_sql) mode and return the SQL text."""
    mod = _load()
    buf = io.StringIO()
    ctx = MigrationContext.configure(dialect_name="postgresql", opts={"as_sql": True, "output_buffer": buf})
    with Operations.context(ctx):
        getattr(mod, fn_name)()
    return [s.strip().rstrip(";") for s in buf.getvalue().split(";\n") if s.strip()]


def test_revision_chain_single_head():
    mod = _load()
    assert mod.revision == "0008_evidence_versions_progress_verification"
    assert mod.down_revision == "0007_query_optimisation"
    cfg = Config(str(BACKEND / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND / "migrations"))
    script = ScriptDirectory.from_config(cfg)
    assert script.get_heads() == ["0008_evidence_versions_progress_verification"]


def test_upgrade_emits_expected_operations():
    sql = "\n".join(_statements("upgrade"))
    for frag in [
        "ADD COLUMN IF NOT EXISTS document_group_id VARCHAR(40)",
        "ADD COLUMN IF NOT EXISTS is_current BOOLEAN DEFAULT true",
        "ADD COLUMN IF NOT EXISTS supersedes_id VARCHAR(40)",
        "ADD COLUMN IF NOT EXISTS change_note TEXT",
        "ALTER COLUMN document_group_id SET NOT NULL",
        "ALTER COLUMN is_current SET NOT NULL",
        "UNIQUE (document_group_id, version)",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_evidence_group_current ON evidence_documents (document_group_id) WHERE is_current",
        "ix_evidence_group ON evidence_documents (document_group_id, version DESC)",
        "verified_physical_progress NUMERIC(5, 2)",
        "ADD COLUMN IF NOT EXISTS verified_by_user_id VARCHAR(40)",
        "ADD COLUMN IF NOT EXISTS verified_at TIMESTAMP WITH TIME ZONE",
        "ADD COLUMN IF NOT EXISTS verification_note TEXT",
        "CHECK (verification_status IN ('UNVERIFIED', 'VERIFIED', 'REJECTED'))",
        "verified_physical_progress IS NULL OR verified_physical_progress BETWEEN 0 AND 100",
        "ALTER COLUMN verification_status SET DEFAULT 'UNVERIFIED'",
        "FOREIGN KEY (verified_by_user_id) REFERENCES users (id)",
        "FOREIGN KEY (supersedes_id) REFERENCES evidence_documents (id)",
        "ix_progress_verification_project ON progress_updates (verification_status, project_id)",
        "ix_progress_project_date ON progress_updates (project_id, progress_date DESC)",
    ]:
        assert frag in sql, frag
    # backfill must happen before the NOT NULL / CHECK steps
    assert sql.index("SET document_group_id = id") < sql.index("document_group_id SET NOT NULL")
    assert sql.index("SET verification_status = 'UNVERIFIED'") < sql.index("ADD CONSTRAINT ck_progress_verification_status")


def test_downgrade_is_symmetrical():
    up = "\n".join(_statements("upgrade"))
    down = "\n".join(_statements("downgrade"))
    for col in ["document_group_id", "is_current", "supersedes_id", "change_note", "verified_physical_progress",
                "verified_by_user_id", "verified_at", "verification_note"]:
        assert f"DROP COLUMN IF EXISTS {col}" in down
    for name in ["uq_evidence_group_current", "ix_evidence_group", "ix_progress_verification_project", "ix_progress_project_date"]:
        assert f"DROP INDEX IF EXISTS {name}" in down
    for name in ["uq_evidence_group_version", "fk_evidence_supersedes_id", "ck_progress_verification_status",
                 "ck_progress_verified_range", "fk_progress_verified_by_user_id"]:
        assert name in up and f"DROP CONSTRAINT IF EXISTS {name}" in down
    assert "'REJECTED'" in down  # REJECTED mapped back before the legacy column semantics return


def test_backfill_statements_on_sqlite():
    updates = [s for s in _statements("upgrade") if s.startswith("UPDATE")]
    assert len(updates) == 5
    eng = create_engine("sqlite://")
    with eng.begin() as c:
        c.execute(text("CREATE TABLE evidence_documents (id TEXT PRIMARY KEY, version INTEGER, "
                       "document_group_id TEXT, is_current BOOLEAN)"))
        c.execute(text("CREATE TABLE progress_updates (id TEXT PRIMARY KEY, reported_physical_progress NUMERIC, "
                       "verification_status TEXT, verified_physical_progress NUMERIC, verified_at TEXT, created_at TEXT)"))
        c.execute(text("INSERT INTO evidence_documents (id, version) VALUES ('evd_a', 1), ('evd_b', 1)"))
        rows = [("p1", 40, None, "2025-01-01"), ("p2", 55, "", "2025-01-02"), ("p3", 60, "VERIFIED", "2025-01-03"),
                ("p4", 70, "Pending", "2025-01-04"), ("p5", 80, "REJECTED", "2025-01-05"),
                ("p6", 10, "UNVERIFIED", "2025-01-06")]
        for pid, rep, st, ca in rows:
            c.execute(text("INSERT INTO progress_updates (id, reported_physical_progress, verification_status, created_at) "
                           "VALUES (:i, :r, :s, :c)"), {"i": pid, "r": rep, "s": st, "c": ca})
        for _ in range(2):  # idempotent: second run changes nothing
            for stmt in updates:
                c.execute(text(stmt))
        ev = c.execute(text("SELECT id, document_group_id, is_current FROM evidence_documents ORDER BY id")).all()
        assert ev == [("evd_a", "evd_a", 1), ("evd_b", "evd_b", 1)]
        pr = {r[0]: r[1:] for r in c.execute(text(
            "SELECT id, verification_status, verified_physical_progress, verified_at FROM progress_updates"))}
        assert pr["p1"] == ("UNVERIFIED", None, None)
        assert pr["p2"] == ("UNVERIFIED", None, None)
        assert pr["p3"] == ("VERIFIED", 60, "2025-01-03")
        assert pr["p4"] == ("UNVERIFIED", None, None)
        assert pr["p5"] == ("REJECTED", None, None)
        assert pr["p6"] == ("UNVERIFIED", None, None)
