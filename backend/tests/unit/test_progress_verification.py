"""Progress verification by a District Authority: RBAC matrix, scope, state/validation rules, stored fields,
audit events, queue/list/dashboard and risk-engine use of the verified value.

Runs the real routes + services against in-memory SQLite (no network, no real database)."""
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from unittest.mock import patch

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core import auth as core_auth
from app.core.db import Base, get_db
from app.core.errors import register_error_handlers
from app.core.rbac import PERMISSIONS, can, permissions_for
from app.features.auth.models import User
from app.features.dashboard import service as dashboard
from app.features.project_management import router as pm_router
from app.features.project_management.models import (ImplementingAgency, Jurisdiction, ProgressUpdate, Project,
                                                    ProjectAssignment)
from app.features.risk_analysis.detectors import payment_progress
from app.features.risk_analysis.seed import DEMO_CONFIG
from app.features.risk_analysis.service import evaluate
from app.shared.enums import (AssignmentStatus, JurisdictionType, ProgressVerificationStatus, ProjectStatus,
                              Role)


@compiles(JSONB, "sqlite")
def _jsonb_sqlite(type_, compiler, **kw):  # noqa: ARG001
    return "JSON"


P, B = DEMO_CONFIG["parameters"], DEMO_CONFIG["bands"]
TABLES = ["jurisdictions", "implementing_agencies", "users", "user_jurisdictions", "projects", "project_assignments",
          "progress_updates"]
NOW = datetime.now(timezone.utc)
URL = "/projects/{p}/progress-updates/{u}/verify"


@pytest.fixture()
def env():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    event.listen(engine, "connect", lambda c, _r: c.create_function("btrim", 1, lambda v: v.strip() if v else v))
    Base.metadata.create_all(engine, tables=[Base.metadata.tables[t] for t in TABLES])
    db = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)()
    jur = [Jurisdiction(id="st", name="State", jurisdiction_type=JurisdictionType.STATE),
           Jurisdiction(id="d1", name="Dist One", jurisdiction_type=JurisdictionType.DISTRICT, parent_jurisdiction_id="st"),
           Jurisdiction(id="d2", name="Dist Two", jurisdiction_type=JurisdictionType.DISTRICT, parent_jurisdiction_id="st")]
    db.add_all(jur)
    db.add_all([ImplementingAgency(id="ia1", name="Agency One", district_id="d1"),
                ImplementingAgency(id="ia2", name="Agency Two", district_id="d2")])
    db.flush()

    def user(uid, role, agency=None, districts=()):
        u = User(id=uid, auth_provider_user_id=f"ap_{uid}", display_name=f"Name {uid}", email=f"{uid}@x.test",
                 role=role, agency_id=agency)
        u.jurisdictions = [j for j in jur if j.id in districts]
        db.add(u)
        return u
    users = {"da1": user("da1", Role.DISTRICT_AUTHORITY, districts=("d1",)),
             "da2": user("da2", Role.DISTRICT_AUTHORITY, districts=("d2",)),
             "ia1": user("ia1", Role.IMPLEMENTING_AGENCY, "ia1"),
             "ia2": user("ia2", Role.IMPLEMENTING_AGENCY, "ia2"),
             "aud": user("aud", Role.DISTRICT_AUDITOR, districts=("d1",)),
             "mp": user("mp", Role.MP_OFFICE, districts=("d1",)),
             "adm": user("adm", Role.PLATFORM_ADMIN)}
    db.flush()

    def project(pid, district, ia, status=ProjectStatus.IN_PROGRESS, record="ACTIVE"):
        db.add(Project(id=pid, source_namespace="T", source_project_id=f"S-{pid}", title=f"Title {pid}",
                       district_id=district, project_status=status, implementing_agency_id=ia, record_status=record,
                       updated_at=NOW - timedelta(days=5)))
        db.add(ProjectAssignment(id=f"asg_{pid}", project_id=pid, implementing_agency_id=ia, assigned_by_user_id="da1",
                                 effective_from=date(2025, 1, 1), assignment_status=AssignmentStatus.ACTIVE, reason="r"))
    project("p1", "d1", "ia1")
    project("p2", "d2", "ia2")
    project("pdone", "d1", "ia1", ProjectStatus.COMPLETED)
    db.flush()

    def upd(uid, project_id, pct, age_days=1, status="UNVERIFIED", by="ia1", pdate=None, **kw):
        db.add(ProgressUpdate(id=uid, source_progress_id=f"SRC-{uid}", project_id=project_id,
                              reported_physical_progress=Decimal(str(pct)), progress_date=pdate or date(2026, 1, 1),
                              reported_by_user_id=by, verification_status=status,
                              created_at=NOW - timedelta(days=age_days), **kw))
    upd("u1", "p1", 40, age_days=10)
    upd("u2", "p1", 55, age_days=3)
    upd("u3", "p2", 30, age_days=20, by="ia2")
    upd("udone", "pdone", 90)
    upd("uself", "p1", 20, age_days=2, by="da1")
    db.commit()

    app = FastAPI()
    register_error_handlers(app)
    app.include_router(pm_router.router)
    state = {"who": "da1"}
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[core_auth.current_user] = lambda: db.get(User, state["who"])
    audit = []

    def fake_record(_db, actor, action, etype, eid, metadata=None, jurisdiction_id=None):
        audit.append({"actor": actor, "action": action, "entity_type": etype, "entity_id": eid,
                      "metadata": metadata, "jurisdiction_id": jurisdiction_id})
    with patch("app.features.ledger.service.record", fake_record):
        client = TestClient(app, raise_server_exceptions=False)
        yield type("Env", (), {"db": db, "client": client, "state": state, "audit": audit, "users": users,
                               "upd": staticmethod(upd)})()
    db.close()


def as_(env, who):
    env.state["who"] = who


def verify(env, uid="u1", project="p1", **body):
    body.setdefault("decision", "VERIFY")
    return env.client.post(URL.format(p=project, u=uid), json=body)


# ---- RBAC ------------------------------------------------------------------------------------------------------
def test_permission_only_district_authority():
    assert PERMISSIONS["project.verify_progress"] == {Role.DISTRICT_AUTHORITY}
    for role in Role:
        assert can(role, "project.verify_progress") == (role == Role.DISTRICT_AUTHORITY)
        assert ("project.verify_progress" in permissions_for(role)) == (role == Role.DISTRICT_AUTHORITY)
    # existing mappings untouched
    assert PERMISSIONS["project.update_progress"] == {Role.IMPLEMENTING_AGENCY}
    assert PERMISSIONS["project.view_progress"] == {Role.MP_OFFICE, Role.DISTRICT_AUTHORITY,
                                                    Role.IMPLEMENTING_AGENCY, Role.DISTRICT_AUDITOR}


@pytest.mark.parametrize("who", ["ia1", "aud", "mp", "adm"])
def test_other_roles_denied_everywhere(env, who):
    as_(env, who)
    assert verify(env).status_code == 403
    assert env.client.get("/progress-updates").status_code == 403
    assert env.audit == []
    assert env.db.get(ProgressUpdate, "u1").verification_status == "UNVERIFIED"


def test_admin_denied_project_progress_list(env):
    as_(env, "adm")
    assert env.client.get("/projects/p1/progress-updates").status_code == 403


# ---- scope -----------------------------------------------------------------------------------------------------
def test_out_of_scope_district_authority_gets_404(env):
    as_(env, "da2")
    assert verify(env, "u1", "p1").status_code == 404
    assert env.client.get("/projects/p1/progress-updates").status_code == 404
    assert env.audit == []


def test_unknown_progress_or_wrong_project_is_404(env):
    assert verify(env, "nope").status_code == 404
    assert verify(env, "u3", "p1").status_code == 404  # u3 belongs to p2


# ---- decisions: stored fields / audit --------------------------------------------------------------------------
def test_verify_without_value_uses_reported(env):
    r = verify(env)
    assert r.status_code == 200
    d = r.json()["data"]
    assert d["verification_status"] == "VERIFIED" and d["verified_physical_progress"] == 40.0
    assert d["verified_by_user_id"] == "da1" and d["verified_by"] == {"id": "da1", "display_name": "Name da1"}
    assert d["verified_at"] and d["reported_physical_progress"] == 40.0
    row = env.db.get(ProgressUpdate, "u1")
    assert row.verified_by_user_id == "da1" and row.verified_at is not None and row.verification_note is None
    assert env.audit == [{"actor": "da1", "action": "PROJECT_PROGRESS_VERIFIED", "entity_type": "project",
                          "entity_id": "p1", "jurisdiction_id": "d1",
                          "metadata": {"project_id": "p1", "progress_id": "u1", "reported": 40.0, "verified": 40.0,
                                       "note_present": False}}]


def test_verify_same_value_explicit_needs_no_note(env):
    assert verify(env, verified_physical_progress=40).status_code == 200


def test_verify_with_correction_requires_note_and_stores_it(env):
    assert verify(env, verified_physical_progress=35).status_code == 422
    assert verify(env, verified_physical_progress=35, note="  ").status_code == 422
    assert env.db.get(ProgressUpdate, "u1").verification_status == "UNVERIFIED"
    r = verify(env, verified_physical_progress=35.5, note="Site visit shows less")
    assert r.status_code == 200
    d = r.json()["data"]
    assert d["verified_physical_progress"] == 35.5 and d["verification_note"] == "Site visit shows less"
    assert env.audit[-1]["metadata"] == {"project_id": "p1", "progress_id": "u1", "reported": 40.0, "verified": 35.5,
                                         "note_present": True}


def test_reject_requires_reason(env):
    assert verify(env, decision="REJECT").status_code == 422
    assert verify(env, decision="REJECT", note=" ").status_code == 422
    assert env.audit == []
    r = verify(env, decision="REJECT", note="Photo does not match")
    assert r.status_code == 200
    d = r.json()["data"]
    assert d["verification_status"] == "REJECTED" and d["verified_physical_progress"] is None
    assert d["verification_note"] == "Photo does not match" and d["verified_by_user_id"] == "da1"
    assert env.audit[-1]["action"] == "PROJECT_PROGRESS_REJECTED"
    assert env.audit[-1]["metadata"] == {"project_id": "p1", "progress_id": "u1", "reported": 40.0, "verified": None,
                                         "note_present": True}


def test_reject_with_value_is_422(env):
    assert verify(env, decision="REJECT", note="x", verified_physical_progress=10).status_code == 422


@pytest.mark.parametrize("body", [{"decision": "MAYBE"}, {"decision": "VERIFY", "verified_physical_progress": 101},
                                  {"decision": "VERIFY", "verified_physical_progress": -1},
                                  {"decision": "VERIFY", "verified_physical_progress": 10.123},
                                  {"decision": "VERIFY", "note": "x" * 1001}, {}])
def test_schema_validation_422(env, body):
    r = env.client.post(URL.format(p="p1", u="u1"), json=body)
    assert r.status_code == 422 and r.json()["error"]["code"] == "VALIDATION_ERROR"


# ---- state rules -----------------------------------------------------------------------------------------------
def test_decision_is_final(env):
    assert verify(env).status_code == 200
    again = verify(env)
    assert again.status_code == 409 and again.json()["error"]["code"] == "INVALID_STATE_TRANSITION"
    assert verify(env, decision="REJECT", note="late").status_code == 409
    assert len(env.audit) == 1


def test_rejected_is_final_too(env):
    assert verify(env, decision="REJECT", note="no").status_code == 200
    assert verify(env).status_code == 409


def test_self_verification_blocked(env):
    r = verify(env, "uself")
    assert r.status_code == 403 and r.json()["error"]["code"] == "FORBIDDEN"
    assert env.db.get(ProgressUpdate, "uself").verification_status == "UNVERIFIED" and env.audit == []


def test_terminal_project_409(env):
    r = verify(env, "udone", "pdone")
    assert r.status_code == 409 and r.json()["error"]["code"] == "INVALID_STATE_TRANSITION"


def test_withdrawn_project_409(env):
    env.db.get(Project, "p1").record_status = "WITHDRAWN"
    env.db.commit()
    assert verify(env).status_code == 409


def test_bumps_updated_at_not_version(env):
    before = env.db.get(Project, "p1")
    old_updated, old_version = before.updated_at, before.version
    assert verify(env).status_code == 200
    p = env.db.get(Project, "p1")
    assert p.version == old_version
    assert p.updated_at.replace(tzinfo=None) > old_updated.replace(tzinfo=None) + timedelta(days=4)


def test_audit_failure_rolls_back_decision(env):
    def boom(*a, **k):
        raise RuntimeError("ledger down")
    with patch("app.features.ledger.service.record", boom):
        assert verify(env).status_code == 500
    env.db.rollback()
    row = env.db.get(ProgressUpdate, "u1")
    env.db.refresh(row)
    assert row.verification_status == "UNVERIFIED" and row.verified_by_user_id is None


def test_progress_row_is_locked_for_update(env):
    from sqlalchemy.dialects import postgresql

    from app.features.project_management import verification
    captured = []
    real = env.db.scalar

    def spy(stmt, *a, **k):
        captured.append(str(stmt.compile(dialect=postgresql.dialect())))
        return real(stmt, *a, **k)
    env.db.scalar = spy
    verify(env)
    assert any("progress_updates" in s and "FOR UPDATE" in s for s in captured)
    assert verification is not None


def test_ia_submission_stays_unverified():
    from pathlib import Path
    src = (Path(__file__).resolve().parents[2] / "app" / "features" / "project_management" / "service.py").read_text(encoding="utf-8")
    assert "verification_status=ProgressVerificationStatus.UNVERIFIED.value" in src
    assert ProgressVerificationStatus.REJECTED.value == "REJECTED"
    assert {s.value for s in ProgressVerificationStatus} == {"UNVERIFIED", "VERIFIED", "REJECTED"}


def test_model_constraints_declared():
    names = {c.name for c in ProgressUpdate.__table__.constraints}
    assert {"ck_progress_verification_status", "ck_progress_verified_range", "ck_progress_range"} <= names
    assert {"ix_progress_verification_project", "ix_progress_project_date"} <= {i.name for i in ProgressUpdate.__table__.indexes}
    for col in ("verified_physical_progress", "verified_by_user_id", "verified_at", "verification_note"):
        assert col in ProgressUpdate.__table__.c


# ---- list + queue ----------------------------------------------------------------------------------------------
def test_project_progress_list_newest_first_with_refs(env):
    env.upd("u9", "p1", 60, age_days=0, status="VERIFIED", pdate=date(2026, 3, 1), verified_physical_progress=Decimal("58"),
            verified_by_user_id="da1", verified_at=NOW)
    env.db.commit()
    r = env.client.get("/projects/p1/progress-updates")
    assert r.status_code == 200
    rows = r.json()["data"]
    assert rows[0]["id"] == "u9" and rows[0]["verified_by"]["display_name"] == "Name da1"
    assert rows[0]["verified_physical_progress"] == 58.0
    assert all("email" not in str(x.get("reported_by")) for x in rows)
    assert rows[0]["progress_date"] >= rows[-1]["progress_date"]


def test_ia_sees_own_project_list_only(env):
    as_(env, "ia1")
    assert env.client.get("/projects/p1/progress-updates").status_code == 200
    assert env.client.get("/projects/p2/progress-updates").status_code == 404


def test_queue_scope_order_and_total(env):
    r = env.client.get("/progress-updates")
    assert r.status_code == 200
    ids = [x["id"] for x in r.json()["data"]]
    assert ids == ["u1", "u2", "uself"]  # oldest first; scoped to d1; terminal project excluded
    assert r.json()["meta"]["total"] == 3
    first = r.json()["data"][0]
    assert first["project"] == {"id": "p1", "source_project_id": "S-p1", "title": "Title p1", "district_id": "d1",
                                "district_name": "Dist One"}
    assert first["reported_physical_progress"] == 40.0 and first["last_verified_physical_progress"] is None
    assert first["age_days"] in (9, 10) and first["reporter_agency"] == "Agency One"
    as_(env, "da2")
    assert [x["id"] for x in env.client.get("/progress-updates").json()["data"]] == ["u3"]


def test_queue_pagination_and_filters(env):
    r = env.client.get("/progress-updates?page=2&page_size=2")
    assert [x["id"] for x in r.json()["data"]] == ["uself"] and r.json()["meta"]["total"] == 3
    assert env.client.get("/progress-updates?district_id=d2").json()["meta"]["total"] == 0  # outside DA1's scope
    assert env.client.get("/progress-updates?status=BOGUS").status_code == 422
    assert env.client.get("/progress-updates?page_size=101").status_code == 422


def test_queue_shows_last_verified_value_and_status_filter(env):
    env.upd("uv", "p1", 70, age_days=30, status="VERIFIED", pdate=date(2025, 12, 1),
            verified_physical_progress=Decimal("65"), verified_by_user_id="da1", verified_at=NOW)
    env.db.commit()
    first = env.client.get("/progress-updates").json()["data"][0]
    assert first["last_verified_physical_progress"] == 65.0
    verified = env.client.get("/progress-updates?status=VERIFIED").json()
    assert [x["id"] for x in verified["data"]] == ["uv"]


def test_decided_update_leaves_queue(env):
    assert verify(env).status_code == 200
    assert "u1" not in [x["id"] for x in env.client.get("/progress-updates").json()["data"]]


# ---- dashboard -------------------------------------------------------------------------------------------------
def test_dashboard_counts_scoped_and_role_gated(env):
    env.upd("v1", "p1", 10, status="VERIFIED", verified_at=NOW - timedelta(days=2), verified_by_user_id="da1")
    env.upd("v_old", "p1", 10, status="VERIFIED", verified_at=NOW - timedelta(days=45), verified_by_user_id="da1")
    env.upd("r1", "p1", 10, status="REJECTED", verified_at=NOW - timedelta(days=1), verified_by_user_id="da1")
    env.upd("v_other", "p2", 10, status="VERIFIED", verified_at=NOW, verified_by_user_id="da2")
    env.db.commit()
    import app.features.risk_analysis.models  # noqa: F401
    import app.features.investigation.models  # noqa: F401
    import app.features.ledger.models  # noqa: F401
    import app.features.evidence_management.models  # noqa: F401
    Base.metadata.create_all(env.db.get_bind(), checkfirst=True)
    s = dashboard.summary(env.db, env.users["da1"])
    assert s["progress_verification"] == {"pending": 3, "verified_30d": 1, "rejected_30d": 1}
    s2 = dashboard.summary(env.db, env.users["da2"])
    assert s2["progress_verification"] == {"pending": 1, "verified_30d": 1, "rejected_30d": 0}
    for who in ("ia1", "aud", "mp"):
        assert dashboard.summary(env.db, env.users[who])["progress_verification"] == {}


# ---- risk engine -----------------------------------------------------------------------------------------------
def prog(i, pct, status, d=date(2026, 3, 1), verified=None):
    return {"id": f"pr{i}", "reported_physical_progress": Decimal(str(pct)), "progress_date": d,
            "verification_status": status, "verified_physical_progress": None if verified is None else Decimal(str(verified))}


def proj(**o):
    base = {"id": "p0", "source_project_id": "S-0", "title": "Hall", "description": "x", "category": "Hall",
            "district_id": "d1", "sanctioned_amount": Decimal("100000"), "quantity": Decimal("100"),
            "unit_of_measure": "sqm", "latitude": 10.0, "longitude": 70.0, "start_date": date(2025, 1, 1),
            "expected_end_date": date(2025, 6, 1), "estimated_amount": None, "project_status": "IN_PROGRESS",
            "is_synthetic": True}
    base.update(o)
    return base


def payment(amount=80000, d=date(2026, 3, 1)):
    return {"id": "pay1", "project_id": "p0", "amount": Decimal(str(amount)), "payment_date": d,
            "contractor_id": "c1", "contractor_source_id": "c1"}


def test_detector_uses_verified_value_over_reported():
    out = payment_progress.detect(proj(), [payment(80000)], [prog(1, 70, "VERIFIED", verified=40)], P, B)
    assert out.detector_version == "1.1.0" and out.calculation_metadata["progress_used"] == "VERIFIED"
    assert out.raw_metric["physical_progress_ratio"] == 0.4 and out.raw_metric["gap"] == 0.4
    assert out.calculation_metadata["reported_value_pct"] == 70.0 and "verified" in out.reason
    assert any("corrected" in c for c in out.calculation_metadata["caveats"])


def test_detector_verified_without_value_falls_back_to_reported():
    out = payment_progress.detect(proj(), [payment(80000)], [prog(1, 45, "VERIFIED")], P, B)
    assert out.raw_metric["physical_progress_ratio"] == 0.45 and out.confidence == "MEDIUM"


def test_detector_ignores_unverified_when_verified_exists():
    rows = [prog(1, 20, "VERIFIED", d=date(2026, 1, 1), verified=20), prog(2, 95, "UNVERIFIED", d=date(2026, 3, 1))]
    out = payment_progress.detect(proj(), [payment(80000)], rows, P, B)
    assert out.raw_metric["physical_progress_ratio"] == 0.2 and "progress:pr1" in out.evidence_refs


def test_detector_ignores_rejected_entirely():
    rows = [prog(1, 20, "VERIFIED", d=date(2026, 1, 1), verified=20), prog(2, 95, "REJECTED", d=date(2026, 3, 1))]
    out = payment_progress.detect(proj(), [payment(80000)], rows, P, B)
    assert out.raw_metric["physical_progress_ratio"] == 0.2 and out.calculation_metadata["rejected_updates_ignored"] == 1
    assert "progress:pr2" not in out.evidence_refs


def test_detector_only_unverified_keeps_low_confidence_path():
    out = payment_progress.detect(proj(), [payment(80000)], [prog(1, 45, "UNVERIFIED")], P, B)
    assert out.available and out.confidence == "LOW" and out.calculation_metadata["progress_used"] == "UNVERIFIED"
    assert "unverified" in out.reason.lower()
    assert "Only unverified progress is available." in out.calculation_metadata["caveats"]


def test_detector_unverified_with_rejected_uses_unverified_low_confidence():
    out = payment_progress.detect(proj(), [payment(80000)],
                                  [prog(1, 99, "REJECTED", d=date(2026, 3, 2)), prog(2, 45, "UNVERIFIED")], P, B)
    assert out.raw_metric["physical_progress_ratio"] == 0.45 and out.confidence == "LOW"


def test_detector_only_rejected_is_unavailable_not_zero():
    out = payment_progress.detect(proj(), [payment(80000)], [prog(1, 99, "REJECTED")], P, B)
    assert not out.available and "rejected" in out.reason.lower()


def test_detector_is_deterministic():
    rows = [prog(1, 20, "VERIFIED", verified=22), prog(2, 30, "UNVERIFIED"), prog(3, 5, "REJECTED")]
    a = payment_progress.detect(proj(), [payment()], rows, P, B)
    b = payment_progress.detect(proj(), [payment()], list(reversed(rows)), P, B)
    assert a == b


def _evaluate(progress):
    pid = "p0"
    p = proj()
    cfg = {"version": "t", "weights": DEMO_CONFIG["weights"], "parameters": P, "bands": B,
           "min_coverage": DEMO_CONFIG["min_coverage"]}
    from collections import defaultdict
    return evaluate(pid, {pid: p}, {pid: [payment()]}, {pid: progress}, defaultdict(int), {pid: None}, cfg, [], None)


def test_snapshot_hash_changes_when_verification_changes():
    unverified = _evaluate([prog(1, 50, "UNVERIFIED")])["snapshot_hash"]
    verified = _evaluate([prog(1, 50, "VERIFIED", verified=50)])["snapshot_hash"]
    corrected = _evaluate([prog(1, 50, "VERIFIED", verified=40)])["snapshot_hash"]
    rejected = _evaluate([prog(1, 50, "REJECTED")])["snapshot_hash"]
    assert len({unverified, verified, corrected, rejected}) == 4
    assert _evaluate([prog(1, 50, "UNVERIFIED")])["snapshot_hash"] == unverified


def test_completeness_flags():
    res = _evaluate([prog(1, 50, "REJECTED")])["completeness"]["checks"]
    assert res["progress_reported"] is False and res["verified_progress"] is False
    res = _evaluate([prog(1, 50, "VERIFIED", verified=40)])["completeness"]["checks"]
    assert res["progress_reported"] is True and res["verified_progress"] is True


def test_risk_loader_selects_verified_fields(env):
    """_load passes verified_physical_progress / verified_at through to the detector input."""
    from app.features.risk_analysis.service import _load
    TABLES_EXTRA = ["evidence_documents", "payments", "contractors"]
    Base.metadata.create_all(env.db.get_bind(), tables=[Base.metadata.tables[t] for t in TABLES_EXTRA])
    env.upd("uv", "p1", 70, status="VERIFIED", verified_physical_progress=Decimal("60"), verified_by_user_id="da1",
            verified_at=NOW)
    env.db.commit()
    _, _, progs, _ = _load(env.db, {"d1"})
    row = next(x for x in progs["p1"] if x["id"] == "uv")
    assert row["verified_physical_progress"] == Decimal("60") and row["verified_at"] is not None
    assert set(select(ProgressUpdate).selected_columns.keys()) >= {"verified_physical_progress"}


# ---- IA submission evidence rule (current, ACTIVE, project-level only) ------------------------------------------
@pytest.mark.parametrize("kw,ok", [({}, True), ({"is_current": False}, False), ({"record_status": "WITHDRAWN"}, False),
                                   ({"investigation_id": "inv1"}, False), ({"project_id": "p2"}, False)])
def test_ia_progress_evidence_must_be_current_active_project_level(env, kw, ok):
    from app.features.evidence_management.models import EvidenceDocument
    Base.metadata.create_all(env.db.get_bind(), tables=[Base.metadata.tables["evidence_documents"]], checkfirst=True)
    env.db.add(EvidenceDocument(id="ev1", document_type="X", original_filename="a.pdf",
                                **{"project_id": "p1", **kw}))
    env.db.commit()
    as_(env, "ia1")
    r = env.client.post("/projects/p1/progress-updates",
                        json={"reported_physical_progress": 50, "progress_date": "2026-02-01", "evidence_id": "ev1"})
    assert (r.status_code == 201) == ok, r.text
    if ok:
        assert r.json()["data"]["verification_status"] == "UNVERIFIED"
    else:
        assert r.status_code == 422


def test_evidence_group_defaults_on_direct_insert(env):
    from app.features.evidence_management.models import EvidenceDocument
    Base.metadata.create_all(env.db.get_bind(), tables=[Base.metadata.tables["evidence_documents"]], checkfirst=True)
    d = EvidenceDocument(id="evx", document_type="X", original_filename="a.pdf")
    env.db.add(d)
    env.db.commit()
    assert d.document_group_id == "evx" and d.is_current is True
