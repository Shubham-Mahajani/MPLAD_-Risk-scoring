"""Investigation report JSON/PDF, risk-queue CSV, REPORT_EXPORTED audit, audit hash-chain verification."""
import csv
import io

import shubham_helpers as sh
from app.core.db import SessionLocal, engine
from app.features.ledger.models import AuditEvent
from app.features.reporting.service import CSV_COLUMNS
from shubham_helpers import H, open_case
from sqlalchemy import select, text

client, world = sh.client, sh.world

SECTIONS = ["case_reference", "project", "reason_for_review", "detector_calculations", "evidence_examined",
            "missing_information", "reviewer_observations", "ai_draft", "human_conclusion", "reviewer", "timestamps"]


def test_investigation_report_json_and_pdf(client, world):
    inv = open_case(client, world)
    client.post(f"/api/v1/investigations/{inv['id']}/notes", json={"note_type": "REVIEW_NOTE", "note_text": "Checked MB"},
                headers=H(world, "aud_k"))
    r = client.get(f"/api/v1/reports/investigations/{inv['id']}", headers=H(world, "aud_k"))
    assert r.status_code == 200
    rep = r.json()["data"]
    for s in SECTIONS:
        assert s in rep, s
    assert rep["case_reference"] == inv["id"] and rep["disclaimer"]
    assert [n["note_text"] for n in rep["reviewer_observations"]] == ["Checked MB"]
    assert rep["human_conclusion"]["outcome"] is None
    pdf = client.get(f"/api/v1/reports/investigations/{inv['id']}", params={"format": "pdf"}, headers=H(world, "auth_k"))
    assert pdf.status_code == 200 and pdf.headers["content-type"] == "application/pdf"
    assert pdf.content.startswith(b"%PDF-") and pdf.content.rstrip().endswith(b"%%EOF")
    assert client.get(f"/api/v1/reports/investigations/{inv['id']}", headers=H(world, "aud_n")).status_code == 404
    assert client.get(f"/api/v1/reports/investigations/{inv['id']}", headers=H(world, "ia_1")).status_code == 403
    with SessionLocal() as db:
        assert db.scalar(select(AuditEvent).where(AuditEvent.action == "REPORT_EXPORTED",
                                                  AuditEvent.entity_id == inv["id"]))


def test_risk_queue_csv(client, world):
    run = client.post("/api/v1/risk-assessments", json={"project_ids": [world["proj_k"]["id"]]}, headers=H(world, "aud_k"))
    assert run.status_code in (200, 201), run.text
    r = client.get("/api/v1/reports/risk-queue.csv", headers=H(world, "auth_k"))
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    lines = r.text.splitlines()
    assert lines[0].startswith("# ") and "human" in lines[0].lower()
    rows = list(csv.reader(io.StringIO("\n".join(lines[1:]))))
    assert rows[0] == CSV_COLUMNS == ["source_project_id", "title", "district_name", "category", "risk_band",
                                      "overall_risk_score", "coverage_score", "status", "scoring_config_version",
                                      "triggered_signals", "assessed_at", "is_synthetic"]
    ids = [x[0] for x in rows[1:]]
    assert world["proj_k"]["id"] in ids and world["proj_n"]["id"] not in ids
    north = client.get("/api/v1/reports/risk-queue.csv", headers=H(world, "aud_n")).text
    assert world["proj_k"]["id"] not in north
    assert client.get("/api/v1/reports/risk-queue.csv", headers=H(world, "mp")).status_code == 403


def test_audit_chain_verify_detects_tamper(client, world):
    open_case(client, world)
    r = client.get("/api/v1/audit-events/verify", headers=H(world, "aud_k"))
    assert r.status_code == 200, r.text
    v = r.json()["data"]
    assert v["valid"] is True and v["checked_events"] > 0 and v["first_broken_event_id"] is None and v["note"]
    assert client.get("/api/v1/audit-events/verify", headers=H(world, "mp")).status_code == 403
    assert client.get("/api/v1/audit-events/verify", headers=H(world, "admin")).status_code == 200
    with SessionLocal() as db:
        target = db.scalar(select(AuditEvent).where(AuditEvent.action == "INVESTIGATION_CREATED")
                           .order_by(AuditEvent.sequence.desc()).limit(1))
        tid, original = target.id, target.action
    try:
        with engine.begin() as c:
            c.execute(text("ALTER TABLE audit_events DISABLE TRIGGER audit_events_no_update_delete"))
            c.execute(text("UPDATE audit_events SET action='TAMPERED' WHERE id=:i"), {"i": tid})
            c.execute(text("ALTER TABLE audit_events ENABLE TRIGGER audit_events_no_update_delete"))
        v = client.get("/api/v1/audit-events/verify", headers=H(world, "aud_k")).json()["data"]
        assert v["valid"] is False and v["first_broken_event_id"] == tid and v["first_broken_at"]
    finally:
        with engine.begin() as c:
            c.execute(text("ALTER TABLE audit_events DISABLE TRIGGER audit_events_no_update_delete"))
            c.execute(text("UPDATE audit_events SET action=:a WHERE id=:i"), {"a": original, "i": tid})
            c.execute(text("ALTER TABLE audit_events ENABLE TRIGGER audit_events_no_update_delete"))
    assert client.get("/api/v1/audit-events/verify", headers=H(world, "aud_k")).json()["data"]["valid"] is True
