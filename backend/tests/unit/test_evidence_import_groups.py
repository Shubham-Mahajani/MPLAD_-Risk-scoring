"""Importer vs evidence version groups: diff against current versions only, withdraw cascades, no file-field edits."""
from datetime import date
from types import SimpleNamespace

import pytest
from sqlalchemy import create_engine, func, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session

import app.features.auth.models  # noqa: F401
import app.features.investigation.models  # noqa: F401
import app.features.risk_analysis.models  # noqa: F401
from app.features.evidence_management.models import EvidenceDocument
from app.features.ingestion import differ, service
from app.features.ingestion.models import RecordVersion
from app.features.project_management.models import Contractor, Project
from app.shared.enums import ProjectStatus


@compiles(JSONB, "sqlite")
def _jsonb_sqlite(*_a, **_k):
    return "JSON"


@pytest.fixture()
def env(monkeypatch):
    events = []
    monkeypatch.setattr(service.ledger, "record", lambda db, actor, action, et, eid, md=None, jur=None: events.append(
        (action, eid, md)))
    engine = create_engine("sqlite://")
    for t in (Contractor, Project, EvidenceDocument, RecordVersion):
        t.__table__.create(engine)
    with Session(engine) as s:
        s.add(Project(id="p1", source_namespace="WORKBOOK", source_project_id="SP1", title="P", district_id="d1",
                      project_status=list(ProjectStatus)[0]))
        s.add(EvidenceDocument(id="v1", source_document_id="DOC-1", project_id="p1", document_type="Invoice",
                               original_filename="sheet.pdf", is_reference_only=True, version=1, is_current=False,
                               document_group_id="v1", source_description="orig"))
        s.add(EvidenceDocument(id="v2", project_id="p1", document_type="Invoice", original_filename="uploaded.pdf",
                               document_group_id="v1", version=2, is_current=True, supersedes_id="v1",
                               sha256="a" * 64, storage_key="evidence/v2/v2", is_reference_only=False,
                               source_description="orig"))
        s.commit()
        yield SimpleNamespace(db=s, events=events)


def rec(**over):
    r = {"source_document_id": "DOC-1", "source_project_id": "SP1", "document_type": "Invoice",
         "original_filename": "sheet.pdf", "document_date": None, "description": "orig", "row": 2}
    r.update(over)
    return r


def accepted(*docs):
    return {"projects": [], "payments": [], "progress": [], "documents": list(docs)}


def build(env, *docs, file_docs=None):
    file_ids = {"projects": {"SP1"}, "documents": {"DOC-1"} if file_docs is None else file_docs}
    return differ.build(env.db, accepted(*docs), file_ids, {"d1"})


def test_reimport_with_uploaded_version_reports_no_changes(env):
    d = build(env, rec())["documents"]
    assert len(d["unchanged"]) == 1 and not d["updated"] and not d["new"] and not d["conflicting"]
    assert d["unchanged"][0]["entity_id"] == "v2"  # compared against the current version, not v1


def test_metadata_change_targets_current_version_only(env):
    d = build(env, rec(description="new text", document_type="Receipt"))["documents"]
    assert len(d["updated"]) == 1 and d["updated"][0]["entity_id"] == "v2"
    assert {c["field"] for c in d["updated"][0]["changes"]} == {"document_type", "source_description"}


def test_filename_of_uploaded_version_never_diffed(env):
    d = build(env, rec(original_filename="other.pdf"))["documents"]
    assert not d["updated"] and len(d["unchanged"]) == 1


def test_filename_still_diffed_for_import_only_current(env):
    env.db.get(EvidenceDocument, "v2").is_current = False
    env.db.get(EvidenceDocument, "v1").is_current = True
    env.db.flush()
    d = build(env, rec(original_filename="renamed.pdf"))["documents"]
    assert d["updated"][0]["entity_id"] == "v1"


def test_update_never_touches_file_fields_or_number(env):
    diff = build(env, rec(description="new text"))
    n = service._apply_updates(env.db, SimpleNamespace(id="u"), SimpleNamespace(id="b", file_sha256="f"), diff, {})
    env.db.commit()
    v1, v2 = env.db.get(EvidenceDocument, "v1"), env.db.get(EvidenceDocument, "v2")
    assert n == 1 and v2.source_description == "new text" and v1.source_description == "orig"
    assert (v2.sha256, v2.storage_key, v2.original_filename, v2.version) == ("a" * 64, "evidence/v2/v2", "uploaded.pdf", 2)
    assert (v1.version, v1.is_current, v2.is_current) == (1, False, True)
    assert env.db.scalar(select(func.count()).select_from(EvidenceDocument).where(
        EvidenceDocument.document_group_id == "v1", EvidenceDocument.is_current.is_(True))) == 1
    rv = env.db.scalars(select(RecordVersion)).one()
    assert rv.source_id == "DOC-1" and rv.entity_id == "v2"


def test_withdraw_cascades_to_every_version(env):
    diff = build(env, file_docs=set())
    removed = diff["documents"]["removed"]
    assert [e["source_id"] for e in removed] == ["DOC-1"]
    assert service._withdraw(env.db, SimpleNamespace(id="u"), SimpleNamespace(id="b", file_sha256="f"), diff) == 1
    env.db.commit()
    assert {d.record_status for d in env.db.scalars(select(EvidenceDocument)).all()} == {"WITHDRAWN"}
    assert {e[1] for e in env.events if e[0] == "RECORD_WITHDRAWN_BY_IMPORT"} == {"v1", "v2"}
    assert env.db.scalar(select(func.count()).select_from(RecordVersion)) == 2
    assert all(r.source_id == "DOC-1" for r in env.db.scalars(select(RecordVersion)))
    assert env.db.get(EvidenceDocument, "v2").sha256 == "a" * 64  # history kept intact


def test_withdrawn_group_is_conflict_on_reimport(env):
    for d in env.db.scalars(select(EvidenceDocument)):
        d.record_status = "WITHDRAWN"
    env.db.flush()
    assert len(build(env, rec())["documents"]["conflicting"]) == 1
