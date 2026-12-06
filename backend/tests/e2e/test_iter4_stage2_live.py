"""Iteration 4 live E2E (public preview + real Clerk tokens): Stage-2 evidence, investigations, AI brief
(dedupe/409), reports, CSV export, audit chain verify, RBAC, and project lifecycle (FOR UPDATE fix).
Prereq: `python scripts/dev_test_users.py --tickets`. Run with: -p no:xdist -p no:randomly (order-dependent)."""
import json
import threading
import time
from pathlib import Path

import pytest
import requests

FRONT_ENV = Path("/app/frontend/.env").read_text()
BASE_URL = [l.split("=", 1)[1] for l in FRONT_ENV.splitlines() if l.startswith("REACT_APP_BACKEND_URL=")][0].rstrip("/")
API = f"{BASE_URL}/api/v1"
TOK = json.loads(Path("/tmp/dev_tokens.json").read_text())
S = "+clerk_test@example.com"
AUD, DA, MP, IA, ADM, PEND = ("auditor.panchganga", "authority.panchganga", "mp.panchganga", "ia.panchganga1",
                              "admin", "pending")
STATE = {}


def h(u):
    return {"Authorization": f"Bearer {TOK[u + S]['token']}"}


def req(method, u, path, **kw):
    return requests.request(method, f"{API}{path}", headers=h(u), timeout=90, **kw)


# --- setup: pick an active Panchgangapur project ---
def test_pick_active_project():
    r = req("GET", AUD, "/projects", params={"page_size": 100})
    assert r.status_code == 200, r.text
    act = [p for p in r.json()["data"] if p["project_status"] in ("IN_PROGRESS", "AGENCY_ASSIGNED", "SANCTIONED",
                                                                   "COMPLETION_REPORTED", "UNDER_VERIFICATION")]
    assert act, "no active project visible to auditor"
    STATE["project"] = act[0]["id"]
    ra = req("GET", AUD, f"/projects/{STATE['project']}/risk-assessments")
    STATE["ra"] = (ra.json()["data"] or [{}])[0].get("id") if ra.status_code == 200 else None


# --- investigations ---
def test_create_investigation_prefilled():
    body = {"project_id": STATE["project"], "title": "TEST_iter4 case", "reason_for_review": "TEST_ e2e iter4"}
    if STATE.get("ra"):
        body["risk_assessment_id"] = STATE["ra"]
    r = req("POST", AUD, "/investigations", json=body)
    assert r.status_code == 201, r.text
    d = r.json()["data"]
    assert d["investigation_status"] == "OPEN" and d["project_id"] == STATE["project"]
    STATE["inv"] = d["id"]
    g = req("GET", AUD, f"/investigations/{d['id']}")
    assert g.status_code == 200 and g.json()["data"]["title"] == "TEST_iter4 case"


def test_investigation_project_filter():
    r = req("GET", AUD, "/investigations", params={"project_id": STATE["project"], "page_size": 100})
    assert r.status_code == 200
    rows = r.json()["data"]
    assert any(x["id"] == STATE["inv"] for x in rows)
    assert all(x["project_id"] == STATE["project"] for x in rows)


def test_rbac_create_investigation_denied():
    body = {"project_id": STATE["project"], "title": "TEST_no", "reason_for_review": "TEST_ no"}
    for u in (DA, MP, IA):
        assert req("POST", u, "/investigations", json=body).status_code in (403, 404), u


# --- evidence ---
def test_upload_evidence_ctrl_filename_and_download_header():
    files = {"file": ("TEST_ev\r\nX-Injected: 1\x07.txt", b"TEST evidence iter4 content\n", "text/plain")}
    r = req("POST", DA, "/evidence", files=files, data={"document_type": "Site inspection note",
                                                        "project_id": STATE["project"]})
    assert r.status_code == 201, r.text
    d = r.json()["data"]
    STATE["ev"] = d["id"]
    assert d["sha256"] and d["mime_type"] == "text/plain"
    dl = req("GET", DA, f"/evidence/{d['id']}/download")
    assert dl.status_code == 200, dl.text
    cd = dl.headers["content-disposition"]
    assert "\r" not in cd and "\n" not in cd and "X-Injected" in cd
    assert "x-injected" not in {k.lower() for k in dl.headers}
    assert dl.content == b"TEST evidence iter4 content\n"
    assert dl.headers.get("x-content-sha256") == d["sha256"]


def test_verify_evidence_match():
    r = req("POST", AUD, f"/evidence/{STATE['ev']}/verify")
    assert r.status_code == 200, r.text
    assert r.json()["data"]["status"] == "MATCH"


def test_evidence_list_for_project():
    r = req("GET", AUD, "/evidence", params={"project_id": STATE["project"]})
    assert r.status_code == 200 and any(e["id"] == STATE["ev"] for e in r.json()["data"])


def test_mp_cannot_upload_evidence():
    files = {"file": ("TEST_mp.txt", b"x", "text/plain")}
    r = req("POST", MP, "/evidence", files=files, data={"document_type": "x1", "project_id": STATE["project"]})
    assert r.status_code == 403


# --- AI brief: concurrent 409, then dedupe ---
def test_ai_brief_concurrent_409_and_dedupe():
    out = []

    def call():
        t = time.time()
        r = req("POST", AUD, f"/investigations/{STATE['inv']}/ai-brief")
        out.append((r.status_code, time.time() - t, r.json()))

    ts = [threading.Thread(target=call) for _ in range(2)]
    ts[0].start(); time.sleep(0.8); ts[1].start()
    for t in ts:
        t.join()
    codes = sorted(o[0] for o in out)
    print("concurrent:", [(o[0], round(o[1], 1)) for o in out])
    assert codes == [201, 409], out
    ok = [o for o in out if o[0] == 201][0][2]["data"]
    assert ok["label"].startswith("AI DRAFT") and ok["summary"]
    STATE["brief_at"] = ok["generated_at"]
    r2 = req("POST", AUD, f"/investigations/{STATE['inv']}/ai-brief")
    assert r2.status_code == 201, r2.text
    assert r2.json()["data"]["generated_at"] == STATE["brief_at"], "dedupe within 15s failed"


def test_ai_brief_rbac():
    assert req("POST", DA, f"/investigations/{STATE['inv']}/ai-brief").status_code == 403


# --- reports ---
def test_pdf_report():
    r = req("GET", AUD, f"/reports/investigations/{STATE['inv']}", params={"format": "pdf"})
    assert r.status_code == 200 and r.content.startswith(b"%PDF")
    assert req("GET", MP, f"/reports/investigations/{STATE['inv']}", params={"format": "pdf"}).status_code == 403


def test_risk_queue_csv_rbac():
    for u in (AUD, DA):
        r = req("GET", u, "/reports/risk-queue.csv")
        assert r.status_code == 200, (u, r.text)
        assert "text/csv" in r.headers["content-type"] and len(r.text.splitlines()) >= 1
    for u in (MP, IA, PEND):
        assert req("GET", u, "/reports/risk-queue.csv").status_code == 403, u


# --- audit chain ---
def test_audit_verify_chain():
    for u in (AUD, DA, ADM):
        r = req("GET", u, "/audit-events/verify")
        assert r.status_code == 200, (u, r.text)
        d = r.json()["data"]
        assert d["valid"] is True and d["checked_events"] > 0, d
    for u in (MP, IA):
        assert req("GET", u, "/audit-events/verify").status_code == 403, u


def test_audit_actions_recorded():
    r = req("GET", AUD, "/audit-events", params={"entity_id": STATE["inv"], "page_size": 100})
    acts = {e["action"] for e in r.json()["data"]}
    assert {"INVESTIGATION_CREATED", "AI_BRIEF_GENERATED"} <= acts, acts


# --- closed investigation blocks evidence ---
def test_closed_investigation_evidence_409():
    r = req("POST", AUD, f"/investigations/{STATE['inv']}/outcome",
            json={"outcome": "CLOSED_ADMINISTRATIVELY", "decision_rationale": "TEST_ iter4 automated closure"})
    assert r.status_code == 200, r.text
    assert r.json()["data"]["investigation_status"] == "CLOSED"
    files = {"file": ("TEST_closed.txt", b"closed case", "text/plain")}
    u = req("POST", AUD, "/evidence", files=files, data={"document_type": "Note", "investigation_id": STATE["inv"]})
    assert u.status_code == 409, u.text
    assert u.json()["error"]["code"] == "INVALID_STATE_TRANSITION"


# --- project lifecycle (FOR UPDATE on outer join fix) ---
def test_project_lifecycle_no_500():
    j = {x["name"]: x["id"] for x in req("GET", DA, "/jurisdictions").json()["data"]}
    did = [v for k, v in j.items() if "Panchgangapur" in k and "District" in k][0]
    r = req("POST", MP, "/projects", json={"title": "TEST_iter4 lifecycle", "district_id": did,
                                          "estimated_amount": "1000.00", "category": "Roads"})
    assert r.status_code == 201, r.text
    pid = r.json()["data"]["id"]
    STATE["lc"] = pid
    f = req("POST", DA, f"/projects/{pid}/feasibility", json={"decision": "FEASIBLE", "feasibility_notes": "TEST ok"})
    assert f.status_code == 200, f.text
    assert f.json()["data"]["project_status"] == "UNDER_FEASIBILITY_REVIEW"
    s = req("POST", DA, f"/projects/{pid}/sanction", json={"decision": "SANCTION", "sanctioned_amount": "900.00",
                                                          "sanction_notes": "TEST sanction"})
    assert s.status_code == 200, s.text
    assert s.json()["data"]["project_status"] == "SANCTIONED"
    v = s.json()["data"]["version"]
    st = req("PATCH", DA, f"/projects/{pid}/status", json={"to_status": "CANCELLED", "reason": "TEST cleanup",
                                                           "expected_version": v})
    assert st.status_code == 200, st.text
    assert st.json()["data"]["project_status"] == "CANCELLED"
    stale = req("PATCH", DA, f"/projects/{pid}/status", json={"to_status": "ON_HOLD", "reason": "TEST stale",
                                                              "expected_version": v})
    assert stale.status_code == 409


def test_pending_user_blocked():
    assert req("GET", PEND, "/projects").status_code == 403
