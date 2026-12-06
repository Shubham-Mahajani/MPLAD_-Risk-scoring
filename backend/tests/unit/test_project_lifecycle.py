"""Project lifecycle rules. Pure tests run anywhere; the end-to-end test needs PostgreSQL and skips otherwise."""
import uuid
from datetime import date

import pytest

from app.features.project_management.schemas import (FeasibilityReviewIn, PaymentCreate,  # noqa: E402
                                                     ProgressUpdateCreate, SanctionIn)
from app.shared.enums import ProjectStatus as PS  # noqa: E402


def test_transition_table():
    pytest.importorskip("psycopg2")
    from app.features.project_management import service
    assert set(service.next_statuses(PS.AGENCY_ASSIGNED)) == {PS.IN_PROGRESS, PS.ON_HOLD, PS.CANCELLED}
    assert PS.COMPLETED in service.next_statuses(PS.UNDER_VERIFICATION)
    assert PS.IN_PROGRESS in service.next_statuses(PS.UNDER_VERIFICATION)
    assert PS.COMPLETED not in service.next_statuses(PS.IN_PROGRESS)
    for terminal in (PS.COMPLETED, PS.CANCELLED, PS.REJECTED):
        assert service.next_statuses(terminal) == []


def test_on_hold_resumes_only_to_previous_status():
    pytest.importorskip("psycopg2")
    from app.features.project_management import service
    assert service.next_statuses(PS.ON_HOLD, PS.IN_PROGRESS) == [PS.IN_PROGRESS, PS.CANCELLED]
    assert service.next_statuses(PS.ON_HOLD) == [PS.CANCELLED]


def test_schema_validation():
    with pytest.raises(ValueError):
        FeasibilityReviewIn(decision="FEASIBLE", feasibility_notes="   ")
    with pytest.raises(ValueError):
        FeasibilityReviewIn(decision="MAYBE", feasibility_notes="notes")
    with pytest.raises(ValueError):
        SanctionIn(decision="SANCTION", sanctioned_amount=-1, sanction_notes="notes")
    with pytest.raises(ValueError):
        PaymentCreate(amount=-1, payment_date=date.today())
    PaymentCreate(amount=0, payment_date=date.today())
    for bad in (-1, 100.5):
        with pytest.raises(ValueError):
            ProgressUpdateCreate(reported_physical_progress=bad, progress_date=date.today())
    ProgressUpdateCreate(reported_physical_progress=100, progress_date=date.today())


# ---- end-to-end against PostgreSQL (skips cleanly when unavailable) ----------------------------------------------

@pytest.fixture(scope="module")
def client():
    pytest.importorskip("psycopg2")
    from sqlalchemy import text

    from app.core.db import SessionLocal, engine
    try:
        with engine.connect() as c:
            c.execute(text("SELECT 1"))
    except Exception:
        pytest.skip("PostgreSQL test database not available")
    from app.core.startup import run_migrations
    from app.seed.reference_data import seed_reference_data
    run_migrations()
    with SessionLocal() as db:
        seed_reference_data(db)
    import server
    from clerk_auth import require_user
    from fastapi import HTTPException, Request
    from fastapi.testclient import TestClient

    def fake_identity(request: Request):
        uid = request.headers.get("x-test-user")
        if not uid:
            raise HTTPException(status_code=401, detail="Not signed in")
        return {"user_id": uid}

    server.app.dependency_overrides[require_user] = fake_identity
    with TestClient(server.app) as c:
        yield c
    server.app.dependency_overrides.pop(require_user, None)


def test_full_lifecycle(client):
    from sqlalchemy import select

    from app.core.db import SessionLocal
    from app.features.auth.models import User
    from app.features.project_management.models import ImplementingAgency, Jurisdiction, Project
    from app.shared.enums import Role

    run = uuid.uuid4().hex[:6]
    with SessionLocal() as db:
        district = db.scalar(select(Jurisdiction).where(Jurisdiction.name == "Panchgangapur District"))
        other = db.scalar(select(Jurisdiction).where(Jurisdiction.name == "Malnadpur District"))
        agency = db.scalar(select(ImplementingAgency).where(ImplementingAgency.district_id == district.id,
                                                            ImplementingAgency.is_active.is_(True)))
        foreign = db.scalar(select(ImplementingAgency).where(ImplementingAgency.district_id == other.id))
        da = User(auth_provider_user_id=f"lc_da_{run}", email=f"da{run}@example.test", display_name="da",
                  role=Role.DISTRICT_AUTHORITY, is_active=True, auth_env="preview")
        da.jurisdictions = [district]
        ia = User(auth_provider_user_id=f"lc_ia_{run}", email=f"ia{run}@example.test", display_name="ia",
                  role=Role.IMPLEMENTING_AGENCY, is_active=True, auth_env="preview", agency_id=agency.id)
        p = Project(source_namespace="APP_RECOMMENDATION", source_project_id=f"lc-{run}", title="Lifecycle test",
                    district_id=district.id, project_status=PS.RECOMMENDED)
        wd = Project(source_namespace="APP_RECOMMENDATION", source_project_id=f"lcw-{run}", title="Withdrawn",
                     district_id=district.id, project_status=PS.SANCTIONED, record_status="WITHDRAWN")
        db.add_all([da, ia, p, wd])
        db.commit()
        pid, wid, agency_id, foreign_id = p.id, wd.id, agency.id, (foreign.id if foreign else None)
    D, I = {"x-test-user": f"lc_da_{run}"}, {"x-test-user": f"lc_ia_{run}"}
    base = f"/api/v1/projects/{pid}"

    # feasibility -> sanction
    assert client.post(f"{base}/sanction", headers=D, json={"decision": "SANCTION", "sanctioned_amount": "10",
                                                            "sanction_notes": "too early"}).status_code == 409
    r = client.post(f"{base}/feasibility", headers=D, json={"decision": "FEASIBLE", "feasibility_notes": "Looks feasible"})
    assert r.status_code == 200 and r.json()["data"]["project_status"] == "UNDER_FEASIBILITY_REVIEW"
    assert client.post(f"{base}/feasibility", headers=D, json={"decision": "FEASIBLE",
                                                               "feasibility_notes": "again"}).status_code == 409
    assert client.post(f"{base}/sanction", headers=D, json={"decision": "SANCTION",
                                                            "sanction_notes": "no amount"}).status_code == 422
    assert client.post(f"{base}/payments", headers=D, json={"amount": "1", "payment_date": "2025-01-01"}).status_code == 409
    r = client.post(f"{base}/sanction", headers=D, json={"decision": "SANCTION", "sanctioned_amount": "500000.00",
                                                         "sanction_notes": "Approved"})
    d = r.json()["data"]
    assert r.status_code == 200 and d["project_status"] == "SANCTIONED" and d["sanctioned_at"] and d["sanctioned_by_user_id"]

    # assignment moves SANCTIONED -> AGENCY_ASSIGNED; withdrawn project blocked; foreign-district agency rejected
    r = client.post(f"/api/v1/projects/{wid}/assignments", headers=D, json={"implementing_agency_id": agency_id, "reason": "try"})
    assert r.status_code == 409
    if foreign_id:
        assert client.post(f"{base}/assignments", headers=D,
                           json={"implementing_agency_id": foreign_id, "reason": "wrong district"}).status_code == 422
    assert client.post(f"{base}/assignments", headers=D, json={"implementing_agency_id": agency_id,
                                                               "reason": "Assign"}).status_code == 201
    d = client.get(base, headers=D).json()["data"]
    assert d["project_status"] == "AGENCY_ASSIGNED" and "IN_PROGRESS" in d["allowed_transitions"]

    # status machine
    bad = client.patch(f"{base}/status", headers=D, json={"to_status": "COMPLETED", "reason": "skip ahead"})
    assert bad.status_code == 409 and bad.json()["error"]["code"] == "INVALID_STATE_TRANSITION"
    assert client.patch(f"{base}/status", headers=D, json={"to_status": "IN_PROGRESS", "reason": "Work started"}).status_code == 200
    assert client.patch(f"{base}/status", headers=D, json={"to_status": "ON_HOLD", "reason": "Monsoon"}).status_code == 200
    assert client.patch(f"{base}/status", headers=D, json={"to_status": "COMPLETION_REPORTED", "reason": "nope"}).status_code == 409
    r = client.patch(f"{base}/status", headers=D, json={"to_status": "IN_PROGRESS", "reason": "Resumed"})
    assert r.status_code == 200 and r.json()["data"]["project_status"] == "IN_PROGRESS"

    # progress (IA only) and payments (DA only)
    r = client.post(f"{base}/progress-updates", headers=I, json={"reported_physical_progress": 40, "progress_date": "2025-03-01"})
    assert r.status_code == 201 and r.json()["data"]["verification_status"] == "UNVERIFIED"
    assert client.post(f"{base}/progress-updates", headers=I,
                       json={"reported_physical_progress": 101, "progress_date": "2025-03-01"}).status_code == 422
    assert client.post(f"{base}/progress-updates", headers=D,
                       json={"reported_physical_progress": 10, "progress_date": "2025-03-01"}).status_code == 403
    assert client.post(f"{base}/payments", headers=I, json={"amount": "1", "payment_date": "2025-01-01"}).status_code == 403
    assert client.post(f"{base}/payments", headers=D, json={"amount": "-1", "payment_date": "2025-01-01"}).status_code == 422
    assert client.post(f"{base}/payments", headers=D, json={"amount": "1", "payment_date": "2025-01-01",
                                                            "contractor_id": "nope"}).status_code == 422
    r = client.post(f"{base}/payments", headers=D, json={"amount": "1000.50", "payment_date": "2025-03-02"})
    assert r.status_code == 201 and r.json()["data"]["source_payment_id"].startswith("APP-")
    d = client.get(base, headers=D).json()["data"]
    assert d["payments_total"] == "1000.50" and len(d["progress_updates"]) == 1
