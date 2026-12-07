"""RBAC_MATRIX.md required tests, against a real PostgreSQL test database (TEST_DATABASE_URL)."""
import functools
import io
import uuid

import pytest
from fastapi.testclient import TestClient
from openpyxl import Workbook
from sqlalchemy import select, text

from app.core.db import SessionLocal, engine
from app.core.startup import run_migrations
from app.features.auth.models import User
from app.features.project_management.models import ImplementingAgency, Jurisdiction
from app.seed.reference_data import seed_reference_data
from app.shared.enums import Role

RUN = uuid.uuid4().hex[:6]


@pytest.fixture(scope="module")
def client():
    run_migrations()
    with engine.begin() as c:
        c.execute(text("ALTER TABLE audit_events DISABLE TRIGGER audit_events_no_update_delete"))
        c.execute(text("TRUNCATE audit_events, progress_updates, payments, evidence_documents, project_assignments, "
                       "projects, contractors, ingestion_batches, user_jurisdictions, users CASCADE"))
        c.execute(text("ALTER TABLE audit_events ENABLE TRIGGER audit_events_no_update_delete"))
    with SessionLocal() as db:
        seed_reference_data(db)
    import server
    from clerk_auth import require_user

    from fastapi import HTTPException, Request

    def fake_identity(request: Request):
        uid = request.headers.get("x-test-user")
        if not uid:
            raise HTTPException(status_code=401, detail="Not signed in")
        return {"user_id": uid}

    server.app.dependency_overrides[require_user] = fake_identity
    with TestClient(server.app) as c:
        yield c
    server.app.dependency_overrides.clear()


def make_user(key, role, jurisdictions=(), agency_src=None, active=True):
    with SessionLocal() as db:
        u = User(auth_provider_user_id=f"test_{key}_{RUN}", email=f"{key}@example.test", display_name=key, role=role,
                 is_active=active, auth_env="preview")
        u.jurisdictions = list(db.scalars(select(Jurisdiction).where(Jurisdiction.name.in_(jurisdictions))).all())
        if agency_src:
            u.agency_id = db.scalar(select(ImplementingAgency.id).where(ImplementingAgency.source_agency_id == agency_src))
        db.add(u)
        db.commit()
    return {"x-test-user": f"test_{key}_{RUN}"}


@functools.lru_cache(maxsize=1)
def workbook() -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Projects"
    ws.append(["project_id", "title", "description", "category", "state", "district", "sanctioned_amount",
               "quantity", "unit_of_measure", "project_status", "implementing_agency_id"])
    ws.append([f"T-{RUN}-1", "Hall K", "d", "c", "Maharashtra", "Panchgangapur District", 1000, 5, "sqm",
               "SANCTIONED", "SYN-IA-001"])
    ws.append([f"T-{RUN}-2", "Hall K2", "d", "c", "Maharashtra", "Panchgangapur District", 2000, 5, "sqm",
               "SANCTIONED", "SYN-IA-002"])
    pays = wb.create_sheet("Payments")
    pays.append(["payment_id", "project_id", "amount", "payment_date"])
    pays.append([f"TP-{RUN}-1", f"T-{RUN}-1", 400, "2025-02-01"])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


@pytest.fixture(scope="module")
def world(client):
    w = {
        "auth_k": make_user("auth_k", Role.DISTRICT_AUTHORITY, ["Panchgangapur District"]),
        "aud_k": make_user("aud_k", Role.DISTRICT_AUDITOR, ["Panchgangapur District"]),
        "aud_n": make_user("aud_n", Role.DISTRICT_AUDITOR, ["Malnadpur District"]),
        "ia_1": make_user("ia_1", Role.IMPLEMENTING_AGENCY, agency_src="SYN-IA-001"),
        "ia_2": make_user("ia_2", Role.IMPLEMENTING_AGENCY, agency_src="SYN-IA-002"),
        "mp": make_user("mp", Role.MP_OFFICE, ["Panchgangapur Lok Sabha Constituency (Synthetic)"]),
        "admin": make_user("admin", Role.PLATFORM_ADMIN),
        "pending": make_user("pending", None),
        "disabled": make_user("disabled", Role.DISTRICT_AUDITOR, ["Panchgangapur District"], active=False),
    }
    r = client.post("/api/v1/ingestion/preview", headers=w["auth_k"],
                    files={"file": ("t.xlsx", workbook(), "application/octet-stream")})
    assert r.status_code == 201, r.text
    batch = r.json()["data"]
    w["batch_id"] = batch["id"]
    r = client.post(f"/api/v1/ingestion/{batch['id']}/confirm", headers=w["auth_k"])
    assert r.status_code == 200, r.text
    projects = client.get("/api/v1/projects", headers=w["auth_k"]).json()["data"]
    w["p1"] = next(p["id"] for p in projects if p["source_project_id"] == f"T-{RUN}-1")
    w["p2"] = next(p["id"] for p in projects if p["source_project_id"] == f"T-{RUN}-2")
    return w


def test_unauthenticated_and_disabled_denied(client, world):
    assert client.get("/api/v1/projects").json()["error"]["code"] == "AUTH_REQUIRED"
    r = client.get("/api/v1/projects", headers=world["disabled"])
    assert r.status_code == 403 and r.json()["error"]["code"] == "FORBIDDEN"


def test_pending_user_has_no_data_access(client, world):
    assert client.get("/api/v1/auth/me", headers=world["pending"]).json()["data"]["access_pending"] is True
    assert client.get("/api/v1/projects", headers=world["pending"]).status_code == 403


def test_ia_a_cannot_read_ia_b_project(client, world):
    assert client.get(f"/api/v1/projects/{world['p1']}", headers=world["ia_1"]).status_code == 200
    assert client.get(f"/api/v1/projects/{world['p2']}", headers=world["ia_1"]).status_code == 404
    ids = [p["id"] for p in client.get("/api/v1/projects", headers=world["ia_1"]).json()["data"]]
    assert world["p1"] in ids and world["p2"] not in ids


def test_district_b_auditor_cannot_access_district_a(client, world):
    assert client.get(f"/api/v1/projects/{world['p1']}", headers=world["aud_k"]).status_code == 200
    assert client.get(f"/api/v1/projects/{world['p1']}", headers=world["aud_n"]).status_code == 404
    assert client.get("/api/v1/projects", headers=world["aud_n"]).json()["meta"]["total"] == 0


def test_mp_cannot_assign_and_sees_progress_not_payments(client, world):
    r = client.post(f"/api/v1/projects/{world['p1']}/assignments", headers=world["mp"],
                    json={"implementing_agency_id": "x", "reason": "attempt"})
    assert r.status_code == 403
    detail = client.get(f"/api/v1/projects/{world['p1']}", headers=world["mp"]).json()["data"]
    assert "progress_updates" in detail and "payments" not in detail


def test_admin_and_auditor_cannot_assign_agency(client, world):
    for who in ("admin", "aud_k"):
        r = client.post(f"/api/v1/projects/{world['p1']}/assignments", headers=world[who],
                        json={"implementing_agency_id": "x", "reason": "attempt"})
        assert r.status_code == 403


def test_auditor_cannot_edit_payments_or_ingest_as_ia(client, world):
    assert client.post(f"/api/v1/projects/{world['p1']}/payments", headers=world["aud_k"], json={}).status_code in (403, 404, 405)
    r = client.post("/api/v1/ingestion/preview", headers=world["ia_1"], files={"file": ("t.xlsx", workbook(), "x")})
    assert r.status_code == 403


def test_admin_sees_metadata_only_and_access_is_logged(client, world):
    d = client.get(f"/api/v1/projects/{world['p1']}", headers=world["admin"]).json()["data"]
    assert "payments" not in d and "sanctioned_amount" not in d
    events = client.get("/api/v1/audit-events?action=ADMIN_SUPPORT_ACCESS", headers=world["admin"]).json()["data"]
    assert any(e["entity_id"] == world["p1"] for e in events)


def test_double_confirm_and_duplicate_reimport(client, world):
    r = client.post(f"/api/v1/ingestion/{world['batch_id']}/confirm", headers=world["auth_k"])
    assert r.status_code == 409 and r.json()["error"]["code"] == "INVALID_STATE_TRANSITION"
    r = client.post("/api/v1/ingestion/preview", headers=world["auth_k"], files={"file": ("t.xlsx", workbook(), "x")})
    data = r.json()["data"]
    assert any(i["code"] == "DUPLICATE_FILE" for i in data["issues"])
    assert data["summary"]["diff"]["projects"]["unchanged"] == 2 and data["summary"]["can_confirm"] is False
    assert client.post(f"/api/v1/ingestion/{data['id']}/confirm", headers=world["auth_k"]).status_code == 422


def test_other_user_cannot_confirm_or_read_batch(client, world):
    assert client.get(f"/api/v1/ingestion/{world['batch_id']}", headers=world["aud_k"]).status_code == 404


def test_district_authority_reassigns_agency(client, world):
    with SessionLocal() as db:
        ia2 = db.scalar(select(ImplementingAgency.id).where(ImplementingAgency.source_agency_id == "SYN-IA-002"))
    r = client.post(f"/api/v1/projects/{world['p1']}/assignments", headers=world["auth_k"],
                    json={"implementing_agency_id": ia2, "reason": "Reassigned for test"})
    assert r.status_code == 201, r.text
    assert client.get(f"/api/v1/projects/{world['p1']}", headers=world["ia_1"]).status_code == 404
    assert client.get(f"/api/v1/projects/{world['p1']}", headers=world["ia_2"]).status_code == 200
    d = client.get(f"/api/v1/projects/{world['p1']}", headers=world["auth_k"]).json()["data"]
    statuses = sorted(a["assignment_status"] for a in d["assignments"])
    assert statuses == ["ACTIVE", "ENDED"]


def test_admin_access_management_and_last_admin_guard(client, world):
    users = client.get("/api/v1/admin/users", headers=world["admin"]).json()["data"]
    admin_id = next(u["id"] for u in users if u["email"] == "admin@example.test")
    pending_id = next(u["id"] for u in users if u["email"] == "pending@example.test")
    r = client.patch(f"/api/v1/admin/users/{admin_id}", headers=world["admin"], json={"role": "DISTRICT_AUDITOR"})
    assert r.status_code == 409
    assert client.get("/api/v1/admin/users", headers=world["aud_k"]).status_code == 403
    with SessionLocal() as db:
        kid = db.scalar(select(Jurisdiction.id).where(Jurisdiction.name == "Panchgangapur District"))
    r = client.patch(f"/api/v1/admin/users/{pending_id}", headers=world["admin"],
                     json={"role": "DISTRICT_AUDITOR", "jurisdiction_ids": [kid]})
    assert r.status_code == 200
    assert client.get("/api/v1/projects", headers=world["pending"]).status_code == 200


def test_audit_events_are_append_only(client, world):
    with engine.begin() as c:
        with pytest.raises(Exception):
            c.execute(text("UPDATE audit_events SET action = 'X'"))
    events = client.get("/api/v1/audit-events?page_size=100", headers=world["admin"]).json()["data"]
    ordered = sorted(events, key=lambda e: e["sequence"])
    for prev, cur in zip(ordered, ordered[1:]):
        if cur["sequence"] == prev["sequence"] + 1:
            assert cur["previous_event_hash"] == prev["event_hash"]


def corrected_workbook() -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Projects"
    ws.append(["project_id", "title", "description", "category", "state", "district", "sanctioned_amount",
               "quantity", "unit_of_measure", "project_status"])
    ws.append([f"T-{RUN}-1", "Hall K", "d", "c", "Maharashtra", "Panchgangapur District", 1500, 5, "sqm", "SANCTIONED"])
    ws.append([f"T-{RUN}-3", "Hall K3", "d", "c", "Maharashtra", "Panchgangapur District", 900, 5, "sqm", "SANCTIONED"])
    pays = wb.create_sheet("Payments")
    pays.append(["payment_id", "project_id", "amount", "payment_date"])
    pays.append([f"TP-{RUN}-1", f"T-{RUN}-1", 450, "2025-02-01"])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_import_diff_updates_and_withdrawals(client, world):
    h = world["auth_k"]
    other = make_user("auth_k2", Role.DISTRICT_AUTHORITY, ["Panchgangapur District"])
    first = client.post("/api/v1/ingestion/preview", headers=h, files={"file": ("c.xlsx", corrected_workbook(), "x")}).json()["data"]
    stale = client.post("/api/v1/ingestion/preview", headers=other, files={"file": ("c.xlsx", corrected_workbook(), "x")}).json()["data"]
    d = first["summary"]["diff"]
    assert d["projects"] == {"new": 1, "updated": 1, "unchanged": 0, "conflicting": 0, "removed": 1}
    assert d["payments"]["updated"] == 1
    change = first["diff"]["projects"]["updated"][0]["changes"][0]
    assert change["field"] == "sanctioned_amount" and change["incoming"] == "1500"
    r = client.post(f"/api/v1/ingestion/{first['id']}/confirm", headers=h,
                    json={"apply_updates": True, "withdraw_missing": True})
    assert r.status_code == 200, r.text
    created = r.json()["data"]["summary"]["created"]
    assert created["updated"] == 2 and created["withdrawn"] == 1 and created["projects"] == 1
    p1 = client.get(f"/api/v1/projects/{world['p1']}", headers=h).json()["data"]
    assert p1["sanctioned_amount"] == "1500.00" and p1["version"] == 2
    active = [p["id"] for p in client.get("/api/v1/projects?page_size=100", headers=h).json()["data"]]
    withdrawn = [p["id"] for p in client.get("/api/v1/projects?record_status=WITHDRAWN", headers=h).json()["data"]]
    assert world["p2"] not in active and world["p2"] in withdrawn
    events = client.get("/api/v1/audit-events?action=RECORD_UPDATED_BY_IMPORT", headers=world["admin"]).json()["data"]
    assert any(e["entity_id"] == world["p1"] for e in events)
    with SessionLocal() as db:
        from app.features.ingestion.models import RecordVersion
        v = db.scalar(select(RecordVersion).where(RecordVersion.entity_id == world["p1"]))
        assert v.previous_values["sanctioned_amount"] == "1000.00" and v.change_type == "UPDATED"
    r = client.post(f"/api/v1/ingestion/{stale['id']}/confirm", headers=other, json={"apply_updates": True})
    assert r.status_code == 409


def test_risk_engine_permissions_and_queue(client, world):
    from app.features.risk_analysis.seed import seed_risk_config
    with SessionLocal() as db:
        seed_risk_config(db)
    r = client.post("/api/v1/risk-assessments", headers=world["aud_k"], json={})
    assert r.status_code == 201, r.text
    assert r.json()["data"]["scoring_config_version"] == "demo-v2"
    for who in ("auth_k", "mp", "ia_1"):
        assert client.post("/api/v1/risk-assessments", headers=world[who], json={}).status_code == 403
    for who in ("mp", "ia_1", "admin"):
        assert client.get("/api/v1/risk-queue", headers=world[who]).status_code == 403
    q = client.get("/api/v1/risk-queue", headers=world["auth_k"]).json()
    assert q["meta"]["total"] >= 1
    item = q["data"][0]
    assert {d["detector_type"] for d in item["detectors"]} == {"COST_OUTLIER", "PAYMENT_PROGRESS_GAP", "DUPLICATE_SCOPE",
                                                              "CONTRACTOR_CONCENTRATION"}
    assert all(d["normalised_score"] is None for d in item["detectors"] if not d["available"])
    assert client.get("/api/v1/risk-queue", headers=world["aud_n"]).json()["meta"]["total"] == 0
    assert client.get(f"/api/v1/risk-assessments/{item['id']}", headers=world["aud_n"]).status_code == 404
    again = client.post("/api/v1/risk-assessments", headers=world["aud_k"], json={"project_ids": [item["project_id"]]}).json()
    detail = client.get(f"/api/v1/risk-assessments/{again['data']['assessment_ids'][0]}", headers=world["aud_k"]).json()["data"]
    assert detail["assessment_version"] == item["assessment_version"] + 1
    assert detail["input_snapshot_hash"] == item["input_snapshot_hash"]
    assert client.post("/api/v1/risk-assessments", headers=world["admin"], json={}).status_code == 201
