"""Investigation state machine, CLOSED-only-via-outcome, scope isolation, audit events, project untouched."""
import shubham_helpers as sh
from app.core.db import SessionLocal
from app.features.investigation.models import InvestigationStatusHistory
from app.features.ledger.models import AuditEvent
from app.features.project_management.models import Project
from shubham_helpers import H, open_case
from sqlalchemy import select

client, world = sh.client, sh.world

API = "/api/v1/investigations"


def _status(client, w, inv_id, to, user="aud_k"):
    return client.patch(f"{API}/{inv_id}/status", json={"to_status": to, "reason": "test transition"},
                        headers=H(w, user))


def test_create_open_and_history(client, world):
    inv = open_case(client, world)
    assert inv["investigation_status"] == "OPEN"
    assert inv["project"]["id"] == world["proj_k"]["id"] and inv["outcome"] is None
    d = client.get(f"{API}/{inv['id']}", headers=H(world, "aud_k")).json()["data"]
    assert [h["to_status"] for h in d["status_history"]] == ["OPEN"]
    assert d["status_history"][0]["from_status"] is None
    assert d["notes"][0]["note_type"] == "SYSTEM_TRANSITION"
    assert d["allowed_transitions"] == ["ASSIGNED"]  # CLOSED is reached via the outcome endpoint, not listed
    for key in ("project", "assigned_reviewer", "risk_assessment", "evidence", "ai_brief_draft"):
        assert key in d
    with SessionLocal() as db:
        assert db.scalar(select(AuditEvent).where(AuditEvent.entity_id == inv["id"],
                                                  AuditEvent.action == "INVESTIGATION_CREATED"))


def test_create_with_reviewer_is_assigned(client, world):
    inv = open_case(client, world, assigned_reviewer_id=world["aud_k2"]["id"])
    assert inv["investigation_status"] == "ASSIGNED"
    assert inv["assigned_reviewer"]["id"] == world["aud_k2"]["id"]


def test_invalid_reviewers_rejected(client, world):
    for bad in ("aud_n", "aud_off", "auth_k", "ia_1"):
        r = client.post(API, json={"project_id": world["proj_k"]["id"], "title": "x review", "reason_for_review": "why",
                                   "assigned_reviewer_id": world[bad]["id"]}, headers=H(world, "aud_k"))
        assert r.status_code == 422, bad


def test_full_lifecycle_and_closed_only_via_outcome(client, world):
    inv = open_case(client, world)
    iid = inv["id"]
    assert _status(client, world, iid, "UNDER_REVIEW").status_code == 409
    assert _status(client, world, iid, "ASSIGNED").status_code == 422
    r = client.patch(f"{API}/{iid}/assign", json={"assigned_reviewer_id": world["aud_k"]["id"]}, headers=H(world, "aud_k"))
    assert r.status_code == 200 and r.json()["data"]["investigation_status"] == "ASSIGNED"
    for to in ("UNDER_REVIEW", "AWAITING_INFORMATION", "UNDER_REVIEW", "ESCALATED", "UNDER_REVIEW"):
        r = _status(client, world, iid, to)
        assert r.status_code == 200, (to, r.text)
    r = _status(client, world, iid, "CLOSED")
    assert r.status_code == 409 and r.json()["error"]["code"] == "INVALID_STATE_TRANSITION"
    assert _status(client, world, iid, "OPEN").status_code == 409
    short = client.post(f"{API}/{iid}/outcome", json={"outcome": "NOT_SUBSTANTIATED", "decision_rationale": "short"},
                        headers=H(world, "aud_k"))
    assert short.status_code == 422
    bad = client.post(f"{API}/{iid}/outcome", json={"outcome": "GUILTY", "decision_rationale": "x" * 20},
                      headers=H(world, "aud_k"))
    assert bad.status_code == 422
    ok = client.post(f"{API}/{iid}/outcome", json={"outcome": "NOT_SUBSTANTIATED",
                                                    "decision_rationale": "Site photos and measurement book reconcile.",
                                                    "follow_up_actions": "None"}, headers=H(world, "aud_k"))
    assert ok.status_code == 200, ok.text
    data = ok.json()["data"]
    assert data["investigation_status"] == "CLOSED" and data["closed_at"] and data["outcome"] == "NOT_SUBSTANTIATED"
    again = client.post(f"{API}/{iid}/outcome", json={"outcome": "INSUFFICIENT_EVIDENCE",
                                                       "decision_rationale": "another rationale here"}, headers=H(world, "aud_k"))
    assert again.status_code == 409
    assert _status(client, world, iid, "UNDER_REVIEW").status_code == 409
    assert client.post(f"{API}/{iid}/notes", json={"note_type": "REVIEW_NOTE", "note_text": "late"},
                       headers=H(world, "aud_k")).status_code == 409
    assert client.patch(f"{API}/{iid}/assign", json={"assigned_reviewer_id": world["aud_k2"]["id"]},
                        headers=H(world, "aud_k")).status_code == 409
    with SessionLocal() as db:
        hist = db.scalars(select(InvestigationStatusHistory.to_status).where(
            InvestigationStatusHistory.investigation_id == iid).order_by(InvestigationStatusHistory.changed_at)).all()
        assert hist == ["OPEN", "ASSIGNED", "UNDER_REVIEW", "AWAITING_INFORMATION", "UNDER_REVIEW", "ESCALATED",
                        "UNDER_REVIEW", "CLOSED"]
        actions = set(db.scalars(select(AuditEvent.action).where(AuditEvent.entity_id == iid)).all())
        assert {"INVESTIGATION_CREATED", "INVESTIGATION_ASSIGNED", "INVESTIGATION_STATUS_CHANGED",
                "INVESTIGATION_OUTCOME_RECORDED"} <= actions
        assert db.get(Project, world["proj_k"]["id"]).project_status.value == world["proj_k"]["status"].value


def test_notes_rules(client, world):
    iid = open_case(client, world)["id"]
    sys_note = client.post(f"{API}/{iid}/notes", json={"note_type": "SYSTEM_TRANSITION", "note_text": "forged"},
                           headers=H(world, "aud_k"))
    assert sys_note.status_code == 422
    unknown = client.post(f"{API}/{iid}/notes", json={"note_type": "REVIEW_NOTE", "note_text": "see",
                                                      "evidence_refs": ["evd_does_not_exist"]}, headers=H(world, "aud_k"))
    assert unknown.status_code == 422
    ok = client.post(f"{API}/{iid}/notes", json={"note_type": "INFORMATION_REQUEST", "note_text": "Send MB pages"},
                     headers=H(world, "aud_k"))
    assert ok.status_code == 201 and ok.json()["data"]["author"]["id"] == world["aud_k"]["id"]


def test_scope_isolation_and_roles(client, world):
    iid = open_case(client, world)["id"]
    assert client.get(f"{API}/{iid}", headers=H(world, "aud_n")).status_code == 404
    assert iid not in [i["id"] for i in client.get(API, headers=H(world, "aud_n")).json()["data"]]
    assert client.get(f"{API}/{iid}", headers=H(world, "auth_k")).status_code == 200
    for user in ("ia_1", "mp", "admin"):
        assert client.get(API, headers=H(world, user)).status_code == 403
    assert client.post(API, json={"project_id": world["proj_k"]["id"], "title": "DA try", "reason_for_review": "x y"},
                       headers=H(world, "auth_k")).status_code == 403
    assert _status(client, world, iid, "ASSIGNED", user="auth_k").status_code == 403
    out = client.post(API, json={"project_id": world["proj_n"]["id"], "title": "cross", "reason_for_review": "abc"},
                      headers=H(world, "aud_k"))
    assert out.status_code == 404
    assert client.patch(f"{API}/{iid}/status", json={"to_status": "ASSIGNED", "reason": "abc"},
                        headers=H(world, "aud_n")).status_code == 404


def test_filters_and_assessment_mismatch(client, world):
    iid = open_case(client, world)["id"]
    r = client.get(API, params={"investigation_status": "OPEN", "project_id": world["proj_k"]["id"]},
                   headers=H(world, "aud_k")).json()
    assert iid in [i["id"] for i in r["data"]] and all(i["investigation_status"] == "OPEN" for i in r["data"])
    assert r["meta"]["total"] >= 1
    bad = client.post(API, json={"project_id": world["proj_k"]["id"], "title": "x review", "reason_for_review": "why",
                                 "risk_assessment_id": "ra_missing"}, headers=H(world, "aud_k"))
    assert bad.status_code == 422
