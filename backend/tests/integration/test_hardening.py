"""Closed-case evidence guard, Content-Disposition sanitising, AI brief dedupe and failure audit."""
import json

import shubham_helpers as sh
from app.core import config
from app.core.db import SessionLocal
from app.features.investigator_agent import service as agent
from app.features.ledger.models import AuditEvent
from shubham_helpers import H, open_case
from sqlalchemy import select

client, world = sh.client, sh.world


def _close(client, w, inv_id):
    r = client.post(f"/api/v1/investigations/{inv_id}/outcome", headers=H(w, "aud_k"),
                    json={"outcome": "NOT_SUBSTANTIATED", "decision_rationale": "Records reconcile on review."})
    assert r.status_code in (200, 201), r.text


def test_upload_to_closed_case_rejected(client, world):
    inv = open_case(client, world)
    _close(client, world, inv["id"])
    r = client.post("/api/v1/evidence", files={"file": ("a.txt", b"hello", "text/plain")},
                    data={"document_type": "LETTER", "investigation_id": inv["id"]}, headers=H(world, "aud_k"))
    assert r.status_code == 409


def test_download_strips_control_chars(client, world):
    up = client.post("/api/v1/evidence", files={"file": ("bad\r\nX-Evil: 1.txt", b"hello", "text/plain")},
                     data={"document_type": "LETTER", "project_id": world["proj_k"]["id"]}, headers=H(world, "auth_k"))
    assert up.status_code == 201, up.text
    r = client.get(f"/api/v1/evidence/{up.json()['data']['id']}/download", headers=H(world, "auth_k"))
    assert r.status_code == 200
    cd = r.headers["content-disposition"]
    assert "\r" not in cd and "\n" not in cd and "x-evil" not in {k.lower() for k in r.headers}


def test_ai_brief_dedupe_and_failure_audit(client, world, monkeypatch):
    monkeypatch.setattr(config, "LLM_API_KEY", "test-key")
    calls = []

    def fake(*a):
        calls.append(1)
        return json.dumps({"summary": "s"})
    monkeypatch.setattr(agent, "call_llm", fake)
    inv = open_case(client, world)
    url = f"/api/v1/investigations/{inv['id']}/ai-brief"
    a = client.post(url, headers=H(world, "aud_k"))
    b = client.post(url, headers=H(world, "aud_k"))
    assert a.status_code == b.status_code == 201
    assert len(calls) == 1 and a.json()["data"]["input_hash"] == b.json()["data"]["input_hash"]

    inv2 = open_case(client, world)
    monkeypatch.setattr(agent, "call_llm", lambda *a: "not json")
    assert client.post(f"/api/v1/investigations/{inv2['id']}/ai-brief", headers=H(world, "aud_k")).status_code == 503
    with SessionLocal() as db:
        ev = db.scalars(select(AuditEvent).where(AuditEvent.entity_id == inv2["id"],
                                                 AuditEvent.action == "AI_BRIEF_FAILED")).all()
    assert len(ev) == 1
