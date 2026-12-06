"""Shared fixtures for Shubham's Stage 1 integration tests (local mplads_test only; never truncates tables)."""
import uuid
from datetime import date
from decimal import Decimal

import pytest
from app.core import config
from app.core.db import SessionLocal
from app.core.startup import run_migrations
from app.features.auth.models import User
from app.features.project_management.models import (
    ImplementingAgency,
    Jurisdiction,
    Payment,
    Project,
    ProjectAssignment,
)
from app.seed.reference_data import seed_reference_data
from app.shared.enums import AssignmentStatus, ProjectStatus, Role
from fastapi import HTTPException, Request
from fastapi.testclient import TestClient
from sqlalchemy import select

RUN = uuid.uuid4().hex[:6]


def assert_test_db():
    assert "supabase" not in str(config.DATABASE_URL), "Refusing to run against Supabase"


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    assert_test_db()
    run_migrations()
    with SessionLocal() as db:
        seed_reference_data(db)
    config.LOCAL_STORAGE_DIR = str(tmp_path_factory.mktemp("evidence"))
    config.FILE_STORAGE_BUCKET = None
    import server
    from clerk_auth import require_user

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
        tag = f"{key}_{RUN}_{uuid.uuid4().hex[:6]}"
        u = User(auth_provider_user_id=f"sb_{tag}", email=f"sb_{tag}@example.test", display_name=key,
                 role=role, is_active=active, auth_env="preview")
        u.jurisdictions = list(db.scalars(select(Jurisdiction).where(Jurisdiction.name.in_(jurisdictions))).all())
        if agency_src:
            u.agency_id = db.scalar(select(ImplementingAgency.id).where(ImplementingAgency.source_agency_id == agency_src))
        db.add(u)
        db.commit()
        return {"headers": {"x-test-user": u.auth_provider_user_id}, "id": u.id}


def make_project(district="Panchgangapur District", agency_src=None, assigned_by=None, status=ProjectStatus.IN_PROGRESS):
    with SessionLocal() as db:
        did = db.scalar(select(Jurisdiction.id).where(Jurisdiction.name == district))
        pid = f"prj_sb_{uuid.uuid4().hex[:10]}"
        p = Project(id=pid, source_namespace="TEST_SB", source_project_id=pid, title=f"Test works {pid}",
                    category="Roads", district_id=did, sanctioned_amount=Decimal(100000), quantity=Decimal(2),
                    unit_of_measure="km", project_status=status, is_synthetic=True)
        db.add(p)
        db.flush()
        if agency_src:
            aid = db.scalar(select(ImplementingAgency.id).where(ImplementingAgency.source_agency_id == agency_src))
            p.implementing_agency_id = aid
            db.add(ProjectAssignment(project_id=pid, implementing_agency_id=aid, assigned_by_user_id=assigned_by,
                                     effective_from=date(2025, 1, 1), assignment_status=AssignmentStatus.ACTIVE,
                                     reason="test"))
        db.add(Payment(project_id=pid, source_payment_id=f"pay_{pid}", amount=Decimal(40000),
                       payment_date=date(2025, 3, 1), payment_stage="RA-1"))
        db.commit()
        return {"id": pid, "status": status}


@pytest.fixture(scope="module")
def world(client):
    w = {
        "auth_k": make_user("auth_k", Role.DISTRICT_AUTHORITY, ["Panchgangapur District"]),
        "aud_k": make_user("aud_k", Role.DISTRICT_AUDITOR, ["Panchgangapur District"]),
        "aud_k2": make_user("aud_k2", Role.DISTRICT_AUDITOR, ["Panchgangapur District"]),
        "aud_n": make_user("aud_n", Role.DISTRICT_AUDITOR, ["Malnadpur District"]),
        "aud_off": make_user("aud_off", Role.DISTRICT_AUDITOR, ["Panchgangapur District"], active=False),
        "ia_1": make_user("ia_1", Role.IMPLEMENTING_AGENCY, agency_src="SYN-IA-001"),
        "ia_2": make_user("ia_2", Role.IMPLEMENTING_AGENCY, agency_src="SYN-IA-002"),
        "mp": make_user("mp", Role.MP_OFFICE, ["Panchgangapur Lok Sabha Constituency (Synthetic)"]),
        "admin": make_user("admin", Role.PLATFORM_ADMIN),
    }
    w["proj_k"] = make_project("Panchgangapur District", "SYN-IA-001", w["auth_k"]["id"])
    w["proj_n"] = make_project("Malnadpur District", "SYN-IA-004", w["auth_k"]["id"])
    return w


def H(w, key):
    return w[key]["headers"]


def open_case(client, w, project_key="proj_k", user="aud_k", **extra):
    body = {"project_id": w[project_key]["id"], "title": "Payment ahead of progress",
            "reason_for_review": "Payments exceed reported physical progress", **extra}
    r = client.post("/api/v1/investigations", json=body, headers=H(w, user))
    assert r.status_code == 201, r.text
    return r.json()["data"]
