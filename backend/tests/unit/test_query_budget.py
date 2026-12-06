"""Query-count budgets: run real service functions against in-memory SQLite and count emitted statements.

Postgres-only types are mapped to SQLite equivalents in this module; only the tables a test needs are created.
"""
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker

from app.core.db import Base
from app.features.auth.models import User
from app.features.evidence_management import service as evidence
from app.features.evidence_management.models import EvidenceDocument
from app.features.investigation import service as inv_service
from app.features.investigation.models import Investigation
from app.features.ledger import service as ledger
from app.features.project_management.models import Jurisdiction, Project
from app.shared.enums import InvestigationStatus, JurisdictionType, ProjectStatus, Role


@compiles(JSONB, "sqlite")
def _jsonb_sqlite(type_, compiler, **kw):  # noqa: ARG001
    return "JSON"


TABLES = ["jurisdictions", "implementing_agencies", "users", "user_jurisdictions", "projects", "investigations",
          "evidence_documents"]


@pytest.fixture()
def db():
    engine = create_engine("sqlite://")
    event.listen(engine, "connect", lambda c, _r: c.create_function("btrim", 1, lambda v: v.strip() if v else v))
    Base.metadata.create_all(engine, tables=[Base.metadata.tables[t] for t in TABLES])
    session = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)()
    yield session
    session.close()


class Counter:
    def __init__(self, engine):
        self.sql = []
        event.listen(engine, "before_cursor_execute", self._on)

    def _on(self, conn, cursor, statement, *a):  # noqa: ARG002
        self.sql.append(statement)

    def reset(self):
        self.sql.clear()


def _seed(db, n_investigations=6):
    state = Jurisdiction(id="st1", name="State", jurisdiction_type=JurisdictionType.STATE)
    districts = [Jurisdiction(id=f"d{i}", name=f"District {i}", jurisdiction_type=JurisdictionType.DISTRICT,
                              parent_jurisdiction_id="st1") for i in range(3)]
    reviewers = [User(id=f"r{i}", auth_provider_user_id=f"ap_r{i}", email=f"r{i}@x", display_name=f"R{i}",
                      role=Role.DISTRICT_AUDITOR) for i in range(3)]
    db.add_all([state, *districts, *reviewers])
    db.flush()
    for i in range(n_investigations):
        p = Project(id=f"p{i}", source_namespace="T", source_project_id=f"P{i}", title="t", district_id=f"d{i % 3}",
                    project_status=ProjectStatus.SANCTIONED)
        db.add(p)
        db.flush()
        db.add(Investigation(id=f"i{i}", project_id=p.id, opened_by_user_id="r0", assigned_reviewer_id=f"r{i % 3}",
                             title="x", reason_for_review="y", investigation_status=InvestigationStatus.ASSIGNED,
                             opened_at=datetime(2026, 1, 1 + i, tzinfo=timezone.utc)))
        db.add(EvidenceDocument(id=f"e{i}", project_id=p.id, document_type="doc", original_filename="a.txt",
                                extracted_text="X" * 5000))
    db.commit()
    return SimpleNamespace(id="a1", role=Role.PLATFORM_ADMIN, jurisdictions=[], agency_id=None)


def test_investigation_list_query_count_is_constant_in_page_size(db):
    admin = _seed(db, 6)
    counter = Counter(db.get_bind())
    for _ in range(2):
        db.expunge_all()
        counter.reset()
        items, total = inv_service.list_investigations(db, admin, {}, 0, 50)
    assert total == 6 and len(items) == 6
    # count + one page (investigation+project+district) + one batched reviewer lookup; was 1 + 1 + 3 per row
    assert len(counter.sql) <= 3
    assert all(i["project"]["district_name"] and i["assigned_reviewer"]["email"] for i in items)
    assert items[0]["opened_at"] > items[-1]["opened_at"]  # ORDER BY opened_at DESC preserved


def test_investigation_list_without_reviewers_skips_reviewer_query(db):
    admin = _seed(db, 2)
    db.query(Investigation).update({"assigned_reviewer_id": None})
    db.commit()
    counter = Counter(db.get_bind())
    items, _ = inv_service.list_investigations(db, admin, {}, 0, 10)
    assert len(counter.sql) == 2 and all(i["assigned_reviewer"] is None for i in items)


def test_evidence_list_never_selects_extracted_text(db):
    admin = _seed(db, 3)
    counter = Counter(db.get_bind())
    items, total = evidence.list_evidence(db, admin, {}, 0, 20)
    assert total == 3 and len(items) == 3 and "extracted_text" not in items[0]
    assert len(counter.sql) == 2
    assert not any("extracted_text" in s for s in counter.sql)


def test_evidence_for_investigation_defers_extracted_text(db):
    admin = _seed(db, 1)
    inv = db.get(Investigation, "i0")
    counter = Counter(db.get_bind())
    rows = evidence.list_for_investigation(db, admin, inv)
    assert len(rows) == 1 and len(counter.sql) == 1 and "extracted_text" not in counter.sql[0]


# ---- ledger: one advisory lock + head read per transaction, not per event --------------------------------------
class _FakeTxn:
    pass


class _FakeLedgerSession:
    def __init__(self):
        self.info, self.executed, self.scalars, self.added, self.txn = {}, [], 0, [], _FakeTxn()

    def get_transaction(self):
        return self.txn

    def execute(self, *a, **k):
        self.executed.append(str(a[0]))

    def scalar(self, *a, **k):
        self.scalars += 1
        return "head0"

    def add(self, obj):
        self.added.append(obj)

    def flush(self):
        pass


def test_ledger_locks_and_reads_head_once_per_transaction():
    s = _FakeLedgerSession()
    first = ledger.record(s, "u1", "A", "x", "1", {})
    second = ledger.record(s, "u1", "B", "x", "2", {})
    third = ledger.record(s, "u1", "C", "x", "3", {})
    assert len(s.executed) == 1 and s.scalars == 1  # lock + head read only for the first event
    assert first.previous_event_hash == "head0"
    assert second.previous_event_hash == first.event_hash and third.previous_event_hash == second.event_hash
    # chain stays valid: each hash recomputes from its predecessor
    for ev in (first, second, third):
        assert ev.event_hash == ledger.compute_hash(ev, ev.previous_event_hash)


def test_ledger_rereads_head_after_commit_or_rollback():
    s = _FakeLedgerSession()
    ledger.record(s, "u1", "A", "x", "1", {})
    s.txn = _FakeTxn()  # a new transaction began (commit/rollback happened): another writer may have appended
    ledger.record(s, "u1", "B", "x", "2", {})
    assert len(s.executed) == 2 and s.scalars == 2


# ---- compile-level guards ---------------------------------------------------------------------------------------
def test_gzip_middleware_registered_in_server():
    import pathlib
    src = (pathlib.Path(__file__).resolve().parents[2] / "server.py").read_text(encoding="utf-8")
    assert "GZipMiddleware, minimum_size=1024" in src


def test_project_write_lock_is_in_the_load_query_not_a_second_refresh():
    from tests.unit.test_query_shape import RecordingSession, _user
    from app.features.project_management import service as pm
    db = RecordingSession()
    pm.get_visible_project(db, _user(), "prj_1", lock=True)  # returns the recorder's dummy row; we inspect SQL only
    assert len(db.statements) == 1 and "FOR UPDATE OF projects" in db.statements[0]


def test_status_before_hold_filters_in_sql_and_is_limited():
    from tests.unit.test_query_shape import RecordingSession
    from app.features.project_management import service as pm
    db = RecordingSession()
    pm._status_before_hold(db, "prj_1")
    assert len(db.statements) == 1
    assert "->>" in db.statements[0] and "LIMIT" in db.statements[0]


def test_csv_export_counts_only_on_first_page():
    from tests.unit.test_query_shape import RecordingSession, _user
    from app.features.risk_analysis import service as risk
    db = RecordingSession()
    risk.queue(db, _user(), {}, 500, 500, total_hint=1200)
    assert len(db.statements) == 1 and "GROUP BY risk_assessments.risk_band" not in db.statements[0]
