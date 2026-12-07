"""FK plan, delete order, post-checks and expectation checks for the synthetic-data reseed (pure / metadata based)."""
from pathlib import Path

from sqlalchemy import func, select, text

from app.seed import legacy_names

DELETE_TABLES = ("projects", "project_assignments", "payments", "progress_updates", "evidence_documents",
                 "investigations", "investigation_notes", "investigation_status_history", "risk_assessments",
                 "detector_results", "record_versions", "ingestion_batches")
KEEP_TABLES = ("users", "user_jurisdictions", "jurisdictions", "implementing_agencies", "contractors",
               "scoring_configs", "benchmark_references", "price_indices", "alembic_version", "audit_events")
# contractors are kept (shared reference data) but contractors.ingestion_batch_id points at ingestion_batches, which are
# deleted: that column is set to NULL first (the old values are saved in the backup and re-applied by restore).
PATCH_COLUMNS = {"contractors": ["ingestion_batch_id"]}
RESET_ACTION = "SYNTHETIC_DATA_RESET"
EXPECTED_ERRORS = {59: "UNKNOWN_REFERENCE", 60: "NEGATIVE_AMOUNT", 61: "DATE_ORDER"}


def delete_order(metadata) -> list[str]:
    """Children first. sorted_tables is parent-first by FK dependency (cycle-free here), so reverse it."""
    return [t.name for t in reversed(metadata.sorted_tables) if t.name in DELETE_TABLES]


def insert_order(metadata) -> list[str]:
    return list(reversed(delete_order(metadata)))


def _covered(child, col) -> bool:
    return child in DELETE_TABLES or col in PATCH_COLUMNS.get(child, ())


def fk_graph_from_metadata(metadata) -> list[tuple]:
    """(child_table, child_col, parent_table) NOT covered, for FKs referencing a DELETE table."""
    out = []
    for t in metadata.tables.values():
        for fk in t.foreign_keys:
            if fk.column.table.name in DELETE_TABLES and not _covered(t.name, fk.parent.name):
                out.append((t.name, fk.parent.name, fk.column.table.name))
    return sorted(out)


def fk_graph_check(conn_or_metadata) -> list[tuple]:
    """Metadata variant when given a MetaData; live variant (pg_constraint) when given a Connection/Session."""
    if hasattr(conn_or_metadata, "sorted_tables"):
        return fk_graph_from_metadata(conn_or_metadata)
    rows = conn_or_metadata.execute(text(
        "SELECT cl.relname, a.attname, pl.relname FROM pg_constraint c "
        "JOIN pg_class cl ON cl.oid = c.conrelid JOIN pg_class pl ON pl.oid = c.confrelid "
        "JOIN pg_namespace n ON n.oid = cl.relnamespace "
        "JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey) "
        "WHERE c.contype = 'f' AND n.nspname = 'public' AND pl.relname = ANY(:t)"), {"t": list(DELETE_TABLES)}).all()
    return sorted((c, col, p) for c, col, p in rows if not _covered(c, col))


def count_tables(conn, metadata, names) -> dict:
    return {n: conn.execute(select(func.count()).select_from(metadata.tables[n])).scalar() for n in names}


def find_old_name_titles(db) -> list:
    from app.features.project_management.models import Project
    rows = db.execute(select(Project.source_project_id, Project.title, Project.location_name)).all()
    return [r[0] for r in rows if legacy_names.has_tokens(r[1]) or legacy_names.has_tokens(r[2])]


def already_reseeded(db) -> bool:
    from app.features.ledger.models import AuditEvent
    return db.scalar(select(func.count()).select_from(AuditEvent).where(AuditEvent.action == RESET_ACTION)) > 0


def alembic_head(backend_dir) -> str:
    from alembic.config import Config
    from alembic.script import ScriptDirectory
    backend = Path(backend_dir)
    cfg = Config(str(backend / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend / "migrations"))
    return ScriptDirectory.from_config(cfg).get_current_head()


def db_alembic_version(conn):
    return conn.execute(text("SELECT version_num FROM alembic_version")).scalar()


def orphan_checks(db, metadata) -> list[str]:
    """Anti-join every FK of the DELETE tables; returns failures like 'payments.project_id: 3 orphan(s)'."""
    fails = []
    for name in DELETE_TABLES:
        t = metadata.tables[name]
        for fk in t.foreign_keys:
            p = fk.column.table
            child = t.c[fk.parent.name]
            target = fk.column
            if p is t:  # self-referential FK (e.g. evidence_documents.supersedes_id): join an alias
                p = t.alias("fk_target")
                target = p.c[fk.column.name]
            q = (select(func.count()).select_from(t.outerjoin(p, child == target))
                 .where(child.is_not(None), target.is_(None)))
            n = db.execute(q).scalar()
            if n:
                fails.append(f"{name}.{fk.parent.name}: {n} orphan(s) -> {p.name}")
    return fails


def post_checks(db, expected: dict) -> list[str]:
    """Failures (empty list = OK). expected: projects, districts_populated, optional payments/progress_updates/documents."""
    from app.core.db import Base
    from app.features.evidence_management.models import EvidenceDocument
    from app.features.project_management.models import (ImplementingAgency, Payment, ProgressUpdate, Project,
                                                        ProjectAssignment)
    from app.features.risk_analysis.models import RiskAssessment
    fails = []
    n = lambda m: db.scalar(select(func.count()).select_from(m))  # noqa: E731
    for key, model in (("projects", Project), ("payments", Payment), ("progress_updates", ProgressUpdate),
                       ("documents", EvidenceDocument)):
        if key in expected and n(model) != expected[key]:
            fails.append(f"{key}: expected {expected[key]}, found {n(model)}")
    districts = db.scalar(select(func.count(func.distinct(Project.district_id))))
    if "districts_populated" in expected and districts != expected["districts_populated"]:
        fails.append(f"districts_populated: expected {expected['districts_populated']}, found {districts}")
    active = {r[0]: r[1] for r in db.execute(select(ProjectAssignment.project_id, ProjectAssignment.implementing_agency_id)
                                             .where(ProjectAssignment.assignment_status == "ACTIVE")).all()}
    agency_district = dict(db.execute(select(ImplementingAgency.id, ImplementingAgency.district_id)).all())
    for pid, src, ag, dist in db.execute(select(Project.id, Project.source_project_id, Project.implementing_agency_id,
                                                Project.district_id)).all():
        if ag and active.get(pid) != ag:
            fails.append(f"{src}: agency without matching ACTIVE assignment")
        elif ag and agency_district.get(ag) not in (None, dist):
            fails.append(f"{src}: agency district differs from project district")
    fails += orphan_checks(db, Base.metadata)
    old = find_old_name_titles(db)
    if old:
        fails.append(f"old-name tokens in {len(old)} project(s): {old[:5]}")
    no_ra = db.scalar(select(func.count()).select_from(Project).where(
        ~select(RiskAssessment.id).where(RiskAssessment.project_id == Project.id,
                                         RiskAssessment.is_latest.is_(True)).exists()))
    if no_ra:
        fails.append(f"{no_ra} project(s) without a latest risk assessment")
    return fails


def check_validation_expectation(issues, expected_error_rows=("SYN-P-0058", "SYN-P-0059", "SYN-P-0060")) -> list[str]:
    """issues: validator issue dicts. Exactly the 3 deliberate Projects rows (n = SYN-P-(n-1)) may be ERRORs."""
    errs = [i for i in issues if i.get("severity") == "ERROR"]
    fails = []
    if any(i.get("code") == "REJECTED_REFERENCE" for i in errs):
        fails.append("REJECTED_REFERENCE cascade present")
    want = {}
    for s in expected_error_rows:
        row = int(s.rsplit("-", 1)[1]) + 1
        want[row] = EXPECTED_ERRORS.get(row)
    got = {(i.get("sheet"), i.get("row")): i.get("code") for i in errs}
    if len(errs) != len(want):
        fails.append(f"expected {len(want)} errors, got {len(errs)}")
    for row, code in want.items():
        if got.get(("projects", row)) != code:
            fails.append(f"projects row {row}: expected {code}, got {got.get(('projects', row))}")
    for (sheet, row), code in got.items():
        if sheet != "projects" or row not in want:
            fails.append(f"unexpected error {code} at {sheet} row {row}")
    return fails
