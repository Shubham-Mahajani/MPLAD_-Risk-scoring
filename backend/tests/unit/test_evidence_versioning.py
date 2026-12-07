"""Evidence versioning: immutable versions per document group, exactly one current, scoped, audited."""
import hashlib
from types import SimpleNamespace

import pytest
from sqlalchemy import create_engine, event, func, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session

import app.features.auth.models  # noqa: F401
import app.features.ingestion.models  # noqa: F401
import app.features.investigation.models  # noqa: F401
import app.features.project_management.models  # noqa: F401
import app.features.risk_analysis.models  # noqa: F401
from app.core.errors import ApiError
from app.core.rbac import can
from app.features.auth.models import User
from app.features.evidence_management import service, storage
from app.features.evidence_management.models import EvidenceDocument
from app.features.investigation.models import Investigation
from app.features.project_management.models import Project
from app.features.project_management.service import project_documents_stmt
from app.shared.enums import InvestigationStatus, ProjectStatus, Role, StorageBackend


@compiles(JSONB, "sqlite")
def _jsonb_sqlite(*_a, **_k):
    return "JSON"


PDF1, PDF2, PDF3 = (b"%PDF-1.4 one", b"%PDF-1.4 two", b"%PDF-1.4 three")


class MemStore:
    backend = StorageBackend.LOCAL

    def __init__(self):
        self.objs = {}

    def put(self, key, data):
        self.objs[key] = data

    def get(self, key):
        return self.objs.get(key)

    def delete(self, key):
        self.objs.pop(key, None)


@pytest.fixture()
def env(monkeypatch):
    store = MemStore()
    monkeypatch.setattr(storage, "default_store", lambda: store)
    monkeypatch.setattr(storage, "store_for", lambda backend: store)
    events = []
    monkeypatch.setattr(service.ledger, "record",
                        lambda db, actor, action, et, eid, md=None, jur=None: events.append(
                            SimpleNamespace(actor=actor, action=action, entity_id=eid, metadata=md, jurisdiction=jur)))

    def fake_scope(db, user):  # DA/AUD: district d1; IA: assigned project p1; others: nothing
        if user.role in (Role.DISTRICT_AUTHORITY, Role.DISTRICT_AUDITOR):
            return Project.district_id == "d1"
        if user.role == Role.IMPLEMENTING_AGENCY:
            return Project.id == "p1"
        return Project.id == "__none__"
    monkeypatch.setattr(service, "visibility_clause", fake_scope)

    engine = create_engine("sqlite://")
    event.listen(engine, "connect", lambda c, _r: c.create_function("btrim", 1, lambda x: x.strip() if x else x))
    from app.features.project_management.models import ImplementingAgency, Jurisdiction
    for t in (Jurisdiction, ImplementingAgency, User, Project, Investigation, EvidenceDocument):
        t.__table__.create(engine)
    app.features.auth.models.user_jurisdictions.create(engine)
    with Session(engine) as s:
        users = {}
        for key, role in (("da", Role.DISTRICT_AUTHORITY), ("ia", Role.IMPLEMENTING_AGENCY),
                          ("aud", Role.DISTRICT_AUDITOR), ("mp", Role.MP_OFFICE), ("adm", Role.PLATFORM_ADMIN)):
            users[key] = User(id=f"u_{key}", auth_provider_user_id=key, display_name=key.upper(), role=role)
        s.add_all(users.values())
        s.add_all([Project(id="p1", source_namespace="T", source_project_id="p1", title="P1", district_id="d1",
                           project_status=ProjectStatus.IN_PROGRESS if hasattr(ProjectStatus, "IN_PROGRESS")
                           else list(ProjectStatus)[0]),
                   Project(id="p2", source_namespace="T", source_project_id="p2", title="P2", district_id="d2",
                           project_status=list(ProjectStatus)[0])])
        s.add_all([Investigation(id="inv_open", project_id="p1", opened_by_user_id="u_da", title="t",
                                 reason_for_review="r", investigation_status=InvestigationStatus.OPEN),
                   Investigation(id="inv_closed", project_id="p1", opened_by_user_id="u_da", title="t",
                                 reason_for_review="r", investigation_status=InvestigationStatus.CLOSED)])
        s.commit()
        yield SimpleNamespace(db=s, users=users, store=store, events=events)


def up(env, who, eid, data, name="f.pdf", note=None, mime="application/pdf"):
    return service.upload_version(env.db, env.users[who], eid, filename=name, client_mime=mime, data=data,
                                  change_note=note)


def first(env, who="da", data=PDF1, **kw):
    return service.upload(env.db, env.users[who], filename="a.pdf", client_mime="application/pdf", data=data,
                          document_type="Invoice", project_id=kw.get("project_id", "p1"),
                          investigation_id=kw.get("investigation_id"), source_description=None, document_date=None)


def current_count(env, group):
    return env.db.scalar(select(func.count()).select_from(EvidenceDocument).where(
        EvidenceDocument.document_group_id == group, EvidenceDocument.is_current.is_(True)))


# ---- first upload / model ----
def test_first_upload_is_group_of_one(env):
    d = first(env)
    assert d["document_group_id"] == d["id"] and d["version"] == 1 and d["is_current"] is True
    assert d["supersedes_id"] is None and d["version_count"] == 1


def test_group_defaults_to_own_id_for_rows_created_directly(env):
    env.db.add(EvidenceDocument(id="raw", project_id="p1", document_type="X", original_filename="r.pdf"))
    env.db.commit()
    row = env.db.get(EvidenceDocument, "raw")
    assert row.document_group_id == "raw" and row.is_current is True


def test_partial_unique_index_blocks_two_current_versions(env):
    d = first(env)
    env.db.add(EvidenceDocument(id="dup", document_group_id=d["id"], project_id="p1", document_type="X",
                                original_filename="r.pdf", version=2, is_current=True))
    with pytest.raises(IntegrityError):
        env.db.commit()
    env.db.rollback()


def test_unique_group_version_blocks_duplicate_numbers(env):
    d = first(env)
    env.db.add(EvidenceDocument(id="dup", document_group_id=d["id"], project_id="p1", document_type="X",
                                original_filename="r.pdf", version=1, is_current=False))
    with pytest.raises(IntegrityError):
        env.db.commit()
    env.db.rollback()


# ---- permissions ----
@pytest.mark.parametrize("role,allowed", [(Role.DISTRICT_AUTHORITY, True), (Role.IMPLEMENTING_AGENCY, True),
                                          (Role.DISTRICT_AUDITOR, True), (Role.MP_OFFICE, False),
                                          (Role.PLATFORM_ADMIN, False)])
def test_upload_permission_matrix(role, allowed):
    assert can(role, "evidence.upload") is allowed


def test_routes_registered_with_permissions():
    from app.features.evidence_management.router import router
    paths = {(m, r.path) for r in router.routes for m in r.methods}
    assert ("POST", "/evidence/{evidence_id}/versions") in paths
    assert ("GET", "/evidence/{evidence_id}/versions") in paths


@pytest.mark.parametrize("who", ["da", "ia", "aud"])
def test_allowed_roles_with_scope_can_add_version(env, who):
    d = first(env)
    v = up(env, who, d["id"], PDF2)
    assert v["version"] == 2 and v["uploaded_by"] == f"u_{who}"


def test_out_of_scope_user_gets_404(env):
    d = first(env)
    with pytest.raises(ApiError) as e:
        up(env, "mp", d["id"], PDF2)  # fake scope: MP sees nothing
    assert e.value.status == 404
    assert current_count(env, d["id"]) == 1


def test_unknown_evidence_404(env):
    with pytest.raises(ApiError) as e:
        up(env, "da", "evd_nope", PDF2)
    assert e.value.status == 404


def test_ia_gets_404_on_investigation_linked_group(env):
    d = first(env, "da", investigation_id=None)
    env.db.get(EvidenceDocument, d["id"]).investigation_id = "inv_open"
    env.db.commit()
    with pytest.raises(ApiError) as e:
        up(env, "ia", d["id"], PDF2)
    assert e.value.status == 404
    assert up(env, "aud", d["id"], PDF2)["version"] == 2


def test_closed_investigation_returns_409(env):
    d = first(env)
    env.db.get(EvidenceDocument, d["id"]).investigation_id = "inv_closed"
    env.db.commit()
    with pytest.raises(ApiError) as e:
        up(env, "da", d["id"], PDF2)
    assert e.value.status == 409 and e.value.code == "INVALID_STATE_TRANSITION"
    assert env.db.scalar(select(func.count()).select_from(EvidenceDocument)) == 1


# ---- rules ----
def test_identical_hash_409_and_nothing_stored(env):
    d = first(env)
    before = dict(env.store.objs)
    with pytest.raises(ApiError) as e:
        up(env, "da", d["id"], PDF1)
    assert e.value.status == 409 and "identical" in e.value.message
    assert env.store.objs == before and current_count(env, d["id"]) == 1


def test_identical_to_old_version_but_not_current_is_allowed(env):
    d = first(env)
    up(env, "da", d["id"], PDF2)
    assert up(env, "da", d["id"], PDF1)["version"] == 3


@pytest.mark.parametrize("name,data,mime,code", [
    ("x.exe", b"MZ", None, "UNSUPPORTED_FILE_TYPE"), ("x.pdf", b"not pdf", None, "UNSUPPORTED_FILE_TYPE"),
    ("x.pdf", b"", None, "VALIDATION_ERROR"), ("x.pdf", PDF2, "image/png", "UNSUPPORTED_FILE_TYPE")])
def test_same_validation_as_first_upload(env, name, data, mime, code):
    d = first(env)
    with pytest.raises(ApiError) as e:
        up(env, "da", d["id"], data, name=name, mime=mime)
    assert e.value.code == code and current_count(env, d["id"]) == 1


def test_too_large_rejected(env, monkeypatch):
    from app.core import config
    monkeypatch.setattr(config, "MAX_UPLOAD_BYTES", 10)
    d = first(env, data=b"%PDF-1.4")
    with pytest.raises(ApiError) as e:
        up(env, "da", d["id"], PDF2)
    assert e.value.status == 413


def test_change_note_limit_and_trim(env):
    d = first(env)
    with pytest.raises(ApiError) as e:
        up(env, "da", d["id"], PDF2, note="x" * 501)
    assert e.value.status == 422
    assert up(env, "da", d["id"], PDF2, note="  fixed total  ")["change_note"] == "fixed total"
    assert up(env, "da", d["id"], PDF3, note="   ")["change_note"] is None


def test_reference_only_current_can_get_first_real_file(env):
    env.db.add(EvidenceDocument(id="ref1", project_id="p1", document_type="X", original_filename="ref.pdf",
                                is_reference_only=True))
    env.db.commit()
    v = up(env, "da", "ref1", PDF1)
    assert v["version"] == 2 and v["is_reference_only"] is False and v["has_file"] is True
    assert env.db.get(EvidenceDocument, "ref1").is_current is False
    assert env.events[-1].metadata["sha256_prev"] is None


def test_version_numbering_and_flag_invariant(env):
    d = first(env)
    g = d["id"]
    v2 = up(env, "da", g, PDF2)
    v3 = up(env, "ia", v2["id"], PDF3)  # anchor may be any version
    assert (v2["version"], v3["version"]) == (2, 3)
    assert v2["supersedes_id"] == g and v3["supersedes_id"] == v2["id"]
    rows = env.db.scalars(select(EvidenceDocument).where(EvidenceDocument.document_group_id == g)
                          .order_by(EvidenceDocument.version)).all()
    assert [r.is_current for r in rows] == [False, False, True]
    assert current_count(env, g) == 1 and v3["version_count"] == 3


def test_anchor_on_old_version_still_builds_on_current(env):
    d = first(env)
    up(env, "da", d["id"], PDF2)
    v3 = up(env, "da", d["id"], PDF3)  # anchor = v1
    assert v3["version"] == 3 and v3["supersedes_id"] != d["id"]


def test_new_version_fields(env):
    d = first(env)
    cur = env.db.get(EvidenceDocument, d["id"])
    cur.last_verify_status = "MATCH"
    env.db.commit()
    v = up(env, "ia", d["id"], PDF2, name="../ev/new.pdf", note="n")
    row = env.db.get(EvidenceDocument, v["id"])
    assert row.sha256 == hashlib.sha256(PDF2).hexdigest() and row.file_size == len(PDF2)
    assert row.storage_key == f"evidence/{v['id']}/v2" and "new.pdf" not in row.storage_key
    assert row.original_filename == "new.pdf" and row.last_verify_status is None
    assert row.project_id == "p1" and row.document_type == "Invoice" and row.uploaded_by == "u_ia"
    assert row.extracted_text is None  # pdf stub carries no text; no crash
    assert env.store.objs[row.storage_key] == PDF2


def test_audit_event_per_version_with_metadata(env):
    d = first(env)
    n = len(env.events)
    v = up(env, "da", d["id"], PDF2, note="why")
    new = env.events[n:]
    assert len(new) == 1 and new[0].action == "EVIDENCE_VERSION_UPLOADED" and new[0].entity_id == v["id"]
    assert new[0].metadata == {"group_id": d["id"], "from_version": 1, "to_version": 2,
                               "sha256_prev": hashlib.sha256(PDF1).hexdigest(),
                               "sha256_new": hashlib.sha256(PDF2).hexdigest(), "change_note": "why"}
    assert new[0].jurisdiction == "d1" and new[0].actor == "u_da"


def test_failure_in_transaction_rolls_back_flags_and_file(env, monkeypatch):
    d = first(env)
    keys = set(env.store.objs)

    def boom(*a, **k):
        raise IntegrityError("x", {}, Exception("dup"))
    monkeypatch.setattr(service.ledger, "record", boom)
    with pytest.raises(ApiError) as e:
        up(env, "da", d["id"], PDF2)
    assert e.value.status == 409
    assert set(env.store.objs) == keys and current_count(env, d["id"]) == 1
    assert env.db.get(EvidenceDocument, d["id"]).is_current is True


def test_other_failure_also_rolls_back(env, monkeypatch):
    d = first(env)
    monkeypatch.setattr(service.ledger, "record", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("audit down")))
    with pytest.raises(RuntimeError):
        up(env, "da", d["id"], PDF2)
    assert current_count(env, d["id"]) == 1 and len(env.store.objs) == 1


def test_lock_current_selects_for_update_and_retries(env):
    from sqlalchemy.dialects import postgresql
    d = first(env)
    stmts = []
    real = env.db.scalar

    def spy(stmt, *a, **k):
        stmts.append(str(stmt.compile(dialect=postgresql.dialect())))
        return real(stmt, *a, **k)
    env.db.scalar = spy
    service._lock_current(env.db, d["id"])
    assert "FOR UPDATE" in stmts[0] and "is_current" in stmts[0]
    with pytest.raises(ApiError) as e:
        service._lock_current(env.db, "no-such-group")
    assert e.value.status == 409


# ---- list / versions ----
def test_list_current_only_by_default_and_history(env):
    a = first(env)
    up(env, "da", a["id"], PDF2)
    b = first(env, data=b"%PDF-1.4 other")
    items, total = service.list_evidence(env.db, env.users["da"], {}, 0, 50)
    assert total == 2 and {i["version"] for i in items} == {2, 1}
    assert all(i["is_current"] for i in items)
    by_group = {i["document_group_id"]: i for i in items}
    assert by_group[a["id"]]["version_count"] == 2 and by_group[b["id"]]["version_count"] == 1
    for k in ("document_group_id", "version", "is_current", "supersedes_id", "change_note", "version_count",
              "id", "original_filename", "sha256", "has_file", "hash_algorithm"):
        assert k in items[0]
    hist, total_h = service.list_evidence(env.db, env.users["da"], {"include_history": True}, 0, 50)
    assert total_h == 3 and len(hist) == 3 and sum(not i["is_current"] for i in hist) == 1


def test_list_versions_newest_first_with_uploader(env):
    a = first(env)
    v2 = up(env, "ia", a["id"], PDF2, note="n2")
    up(env, "da", a["id"], PDF3)
    out = service.list_versions(env.db, env.users["aud"], v2["id"])  # any version id works
    assert [v["version"] for v in out] == [3, 2, 1]
    assert [v["is_current"] for v in out] == [True, False, False]
    for k in ("id", "version", "is_current", "sha256", "file_size", "mime_type", "original_filename", "uploaded_by",
              "uploaded_at", "change_note", "last_verify_status", "last_verified_at", "is_reference_only"):
        assert k in out[0]
    assert out[1]["uploaded_by"] == {"id": "u_ia", "display_name": "IA"} and out[1]["change_note"] == "n2"
    assert "email" not in out[1]["uploaded_by"]


def test_list_versions_visibility_404(env):
    a = first(env)
    with pytest.raises(ApiError) as e:
        service.list_versions(env.db, env.users["mp"], a["id"])
    assert e.value.status == 404
    env.db.get(EvidenceDocument, a["id"]).investigation_id = "inv_open"
    env.db.commit()
    with pytest.raises(ApiError) as e:
        service.list_versions(env.db, env.users["ia"], a["id"])
    assert e.value.status == 404


def test_versions_do_not_leak_across_groups(env):
    a = first(env)
    b = first(env, data=b"%PDF-1.4 other")
    up(env, "da", a["id"], PDF2)
    assert len(service.list_versions(env.db, env.users["da"], b["id"])) == 1


# ---- per-version download / verify ----
def test_download_and_verify_historical_version_do_not_touch_others(env):
    a = first(env)
    v2 = up(env, "da", a["id"], PDF2)
    row, data = service.download(env.db, env.users["da"], a["id"])
    assert data == PDF1 and row.version == 1
    res = service.verify(env.db, env.users["da"], a["id"])
    assert res["status"] == "MATCH" and res["evidence_id"] == a["id"]
    old, cur = env.db.get(EvidenceDocument, a["id"]), env.db.get(EvidenceDocument, v2["id"])
    assert old.last_verify_status == "MATCH" and cur.last_verify_status is None and cur.last_verified_at is None
    assert old.is_current is False and cur.is_current is True  # verify never moves the flag
    # tamper with the old file only
    env.store.objs[old.storage_key] = b"tampered"
    assert service.verify(env.db, env.users["da"], a["id"])["status"] == "MISMATCH"
    assert service.verify(env.db, env.users["da"], v2["id"])["status"] == "MATCH"


# ---- linkage / AI context / project detail ----
def test_investigation_evidence_lists_current_versions_only(env):
    a = first(env)
    v2 = up(env, "da", a["id"], PDF2)
    inv = env.db.get(Investigation, "inv_open")
    ids = [e["id"] for e in service.list_for_investigation(env.db, env.users["da"], inv)]
    assert ids == [v2["id"]]
    assert service.list_for_investigation(env.db, env.users["da"], inv)[0]["version_count"] == 2


def test_old_version_ids_remain_linkable(env):
    a = first(env)
    up(env, "da", a["id"], PDF2)
    assert service.visible_evidence_ids(env.db, env.users["da"], [a["id"]]) == {a["id"]}


def test_ai_context_uses_current_text_only(env, monkeypatch):
    from app.features.investigator_agent import service as agent
    txt1, txt2 = b"first draft text", b"second draft text"
    a = service.upload(env.db, env.users["da"], filename="a.txt", client_mime="text/plain", data=txt1,
                       document_type="Note", project_id="p1", investigation_id=None, source_description=None,
                       document_date=None)
    v2 = service.upload_version(env.db, env.users["da"], a["id"], filename="a.txt", client_mime="text/plain",
                                data=txt2, change_note=None)
    inv = env.db.get(Investigation, "inv_open")
    inv.risk_assessment_id = None
    monkeypatch.setattr(agent, "project_detail", lambda *a, **k: {"id": "p1", "payments": [], "progress_updates": [],
                                                                  "documents": []})
    monkeypatch.setattr(agent, "latest_for_project", lambda *a, **k: None)
    monkeypatch.setattr(agent.investigations, "notes_for", lambda *a, **k: [])
    ctx = agent.build_context(env.db, env.users["da"], inv)
    assert [e["id"] for e in ctx["evidence"]] == [v2["id"]]
    assert ctx["evidence"][0]["extracted_text"] == "second draft text"
    assert "first draft" not in str(ctx)


def test_project_detail_documents_are_current_versions(env):
    a = first(env)
    v2 = up(env, "da", a["id"], PDF2)
    ids = {d.id for d in env.db.scalars(project_documents_stmt(env.users["da"], "p1")).all()}
    assert ids == {v2["id"]}


def test_ingestion_style_rows_are_current_group_of_one(env):
    env.db.add(EvidenceDocument(id="ing1", source_document_id="DOC-1", project_id="p1", document_type="X",
                                original_filename="i.pdf"))
    env.db.commit()
    items, total = service.list_evidence(env.db, env.users["da"], {}, 0, 10)
    assert total == 1 and items[0]["version_count"] == 1 and items[0]["document_group_id"] == "ing1"
