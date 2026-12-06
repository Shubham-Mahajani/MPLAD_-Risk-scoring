import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session

from app import models_registry  # noqa: F401
from app.core.db import Base
from app.seed import reseed_plan as rp


def test_delete_order_children_first():
    order = rp.delete_order(Base.metadata)
    assert set(order) == set(rp.DELETE_TABLES)
    pos = {n: i for i, n in enumerate(order)}
    for child, parent in [("detector_results", "risk_assessments"), ("risk_assessments", "projects"),
                          ("investigations", "risk_assessments"), ("investigation_notes", "investigations"),
                          ("investigation_status_history", "investigations"),
                          ("evidence_documents", "investigations"), ("progress_updates", "evidence_documents"),
                          ("payments", "projects"), ("project_assignments", "projects"),
                          ("projects", "ingestion_batches"), ("record_versions", "ingestion_batches"),
                          ("evidence_documents", "projects")]:
        assert pos[child] < pos[parent], (child, parent)
    assert rp.insert_order(Base.metadata) == order[::-1]


def test_fk_graph_fully_covered_and_keep_disjoint():
    assert rp.fk_graph_check(Base.metadata) == []
    assert not set(rp.KEEP_TABLES) & set(rp.DELETE_TABLES)
    assert "audit_events" in rp.KEEP_TABLES
    assert {t.name for t in Base.metadata.tables.values()} <= set(rp.KEEP_TABLES) | set(rp.DELETE_TABLES)


def test_patch_columns_needed():
    assert ("contractors", "ingestion_batch_id", "ingestion_batches") in {
        (t.name, fk.parent.name, fk.column.table.name) for t in Base.metadata.tables.values() for fk in t.foreign_keys}


def test_expectation():
    ok = [{"sheet": "projects", "row": 59, "code": "UNKNOWN_REFERENCE", "severity": "ERROR"},
          {"sheet": "projects", "row": 60, "code": "NEGATIVE_AMOUNT", "severity": "ERROR"},
          {"sheet": "projects", "row": 61, "code": "DATE_ORDER", "severity": "ERROR"},
          {"sheet": "projects", "row": 23, "code": "BLANK_VALUE", "severity": "WARNING"}]
    assert rp.check_validation_expectation(ok) == []
    assert rp.check_validation_expectation(ok[:2])
    bad = ok + [{"sheet": "payments", "row": 5, "code": "REJECTED_REFERENCE", "severity": "ERROR"}]
    assert len(rp.check_validation_expectation(bad)) >= 2
    wrong = [dict(ok[0], row=58)] + ok[1:3]
    assert rp.check_validation_expectation(wrong)


@pytest.fixture()
def db():
    eng = create_engine("sqlite://")
    event.listen(eng, "connect", lambda c, _r: c.create_function("btrim", 1, lambda v: v.strip() if v else v))
    Base.metadata.create_all(eng)
    with Session(eng) as s:
        yield s


def test_db_helpers_and_post_checks(db):
    from app.features.ledger.models import AuditEvent
    from app.features.project_management.models import Jurisdiction, Project
    from app.shared.enums import JurisdictionType, ProjectStatus
    assert rp.count_tables(db, Base.metadata, ["projects", "payments"]) == {"projects": 0, "payments": 0}
    assert rp.already_reseeded(db) is False
    db.add(AuditEvent(sequence=1, action=rp.RESET_ACTION, entity_type="x", event_hash="h"))
    db.add(Jurisdiction(id="d1", name="D", jurisdiction_type=JurisdictionType.DISTRICT))
    db.add(Project(source_namespace="WORKBOOK", source_project_id="SYN-P-0001", title="Road, Kestrel", district_id="d1",
                   project_status=ProjectStatus.SANCTIONED))
    db.flush()
    assert rp.already_reseeded(db) is True
    assert rp.find_old_name_titles(db) == ["SYN-P-0001"]
    text = " | ".join(rp.post_checks(db, {"projects": 2, "districts_populated": 4}))
    assert "projects: expected 2" in text and "districts_populated" in text and "old-name" in text
    assert "without a latest risk assessment" in text


def test_alembic_head():
    from pathlib import Path
    head = rp.alembic_head(Path(__file__).resolve().parents[2])
    assert head.startswith("0007")
