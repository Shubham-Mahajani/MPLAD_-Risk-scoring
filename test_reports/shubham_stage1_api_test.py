# Shubham Stage 1 Track B API regression: investigations, evidence, audit verify, AI brief, reports
import hashlib
import json
import os

import pytest
import requests

BASE = os.environ["PREVIEW_URL"].rstrip("/") + "/api/v1"
TOK = json.load(open("/tmp/dev_tokens.json"))
SYN_IA_001 = "ia_1a269d794bbb47ae928e873d9354bee0"


def H(who):
    return {"Authorization": f"Bearer {TOK[who + '+clerk_test@example.com']['token']}"}


AUD, AUTH, NB, IA1, IA2, MP, ADM = ("auditor.kestrel", "authority.kestrel", "auditor.northbrook", "ia.kestrel1",
                                    "ia.kestrel2", "mp.kestrel", "admin")
S = {}


def g(who, path, **kw):
    return requests.get(BASE + path, headers=H(who), timeout=60, **kw)


def p(who, path, method="post", **kw):
    return getattr(requests, method)(BASE + path, headers=H(who), timeout=90, **kw)


@pytest.fixture(scope="module", autouse=True)
def setup():
    me = g(AUD, "/auth/me").json()["data"]
    S["me"] = me["id"]
    projs = g(AUD, "/projects", params={"page_size": 100}).json()["data"]
    S["proj"] = projs[0]
    S["ia1_proj"] = next(x for x in projs if x["implementing_agency_id"] == SYN_IA_001)
    S["before_status"] = g(AUD, f"/projects/{S['proj']['id']}").json()["data"]["project_status"]


# --- Investigation workflow
def test_create_open_and_assigned():
    r = p(AUD, "/investigations", json={"project_id": S["proj"]["id"], "title": "TEST_inv open",
                                       "reason_for_review": "TEST_reason"})
    assert r.status_code == 201, r.text
    d = r.json()["data"]
    assert d["investigation_status"] == "OPEN"
    S["inv"] = d["id"]
    r = p(AUD, "/investigations", json={"project_id": S["proj"]["id"], "title": "TEST_inv assigned",
                                       "reason_for_review": "TEST_reason", "assigned_reviewer_id": S["me"]})
    assert r.status_code == 201, r.text
    assert r.json()["data"]["investigation_status"] == "ASSIGNED"
    S["inv2"] = r.json()["data"]["id"]


def test_open_to_assigned_requires_reviewer():
    r = p(AUD, f"/investigations/{S['inv']}/status", "patch", json={"to_status": "ASSIGNED", "reason": "try it"})
    assert r.status_code in (409, 422), r.text
    r = p(AUD, f"/investigations/{S['inv']}/assign", "patch", json={"assigned_reviewer_id": S["me"]})
    assert r.status_code == 200, r.text
    assert r.json()["data"]["investigation_status"] == "ASSIGNED"


def test_transitions_and_invalid():
    inv = S["inv"]
    bad = p(AUD, f"/investigations/{inv}/status", "patch", json={"to_status": "ESCALATED", "reason": "jump"})
    assert bad.status_code == 409 and bad.json()["error"]["code"] == "INVALID_STATE_TRANSITION"
    for to in ["UNDER_REVIEW", "AWAITING_INFORMATION", "UNDER_REVIEW", "ESCALATED", "UNDER_REVIEW"]:
        r = p(AUD, f"/investigations/{inv}/status", "patch", json={"to_status": to, "reason": f"move {to}"})
        assert r.status_code == 200, (to, r.text)
        assert r.json()["data"]["investigation_status"] == to
    c = p(AUD, f"/investigations/{inv}/status", "patch", json={"to_status": "CLOSED", "reason": "close"})
    assert c.status_code == 409 and c.json()["error"]["code"] == "INVALID_STATE_TRANSITION"


def test_notes_validation():
    inv = S["inv"]
    r = p(AUD, f"/investigations/{inv}/notes", json={"note_type": "SYSTEM_TRANSITION", "note_text": "x"})
    assert r.status_code == 422
    r = p(AUD, f"/investigations/{inv}/notes", json={"note_type": "REVIEW_NOTE", "note_text": "x",
                                                    "evidence_refs": ["evd_nope"]})
    assert r.status_code == 422
    r = p(AUD, f"/investigations/{inv}/notes", json={"note_type": "REVIEW_NOTE", "note_text": "TEST_note"})
    assert r.status_code == 201 and r.json()["data"]["note_text"] == "TEST_note"


# --- Evidence
def test_evidence_upload_download_verify():
    body = b"%PDF-1.4\nTEST evidence\n%%EOF"
    r = p(AUD, "/evidence", files={"file": ("TEST_ev.pdf", body, "application/pdf")},
          data={"document_type": "INVOICE", "investigation_id": S["inv"]})
    assert r.status_code == 201, r.text
    d = r.json()["data"]
    assert d["sha256"] == hashlib.sha256(body).hexdigest() and d["has_file"] and d["hash_algorithm"] == "SHA-256"
    S["ev"] = d["id"]
    dl = g(AUD, f"/evidence/{d['id']}/download")
    assert dl.status_code == 200 and dl.content == body
    assert dl.headers["content-disposition"].startswith("attachment")
    assert dl.headers["x-content-sha256"] == d["sha256"] and dl.headers["x-content-type-options"] == "nosniff"
    v = p(AUD, f"/evidence/{d['id']}/verify")
    assert v.status_code == 200 and v.json()["data"]["status"] == "MATCH"
    # note with valid evidence ref
    r = p(AUD, f"/investigations/{S['inv']}/notes", json={"note_type": "REVIEW_NOTE", "note_text": "TEST ref",
                                                         "evidence_refs": [d["id"]]})
    assert r.status_code == 201


def test_evidence_bad_files():
    pid = S["proj"]["id"]
    assert p(AUD, "/evidence", files={"file": ("x.exe", b"MZ..", "application/octet-stream")},
             data={"document_type": "INVOICE", "project_id": pid}).status_code == 422
    assert p(AUD, "/evidence", files={"file": ("x.pdf", b"not a pdf", "application/pdf")},
             data={"document_type": "INVOICE", "project_id": pid}).status_code == 422
    assert p(AUD, "/evidence", files={"file": ("x.txt", b"hello", "text/plain")},
             data={"document_type": "INVOICE"}).status_code == 422


def test_ia_upload_scope():
    other = S["ia1_proj"]["id"]
    r = p(IA2, "/evidence", files={"file": ("TEST.txt", b"hello", "text/plain")},
          data={"document_type": "PHOTO", "project_id": other})
    assert r.status_code == 404, r.text
    r = g(IA1, f"/evidence/{S['ev']}/download")
    assert r.status_code == 404
    lst = g(IA1, "/evidence", params={"page_size": 100}).json()["data"]
    assert all(e["investigation_id"] is None for e in lst)


# --- Scope / RBAC
def test_scope_rbac():
    inv = S["inv"]
    assert g(NB, f"/investigations/{inv}").status_code == 404
    assert g(NB, f"/evidence/{S['ev']}/download").status_code == 404
    assert p(NB, f"/evidence/{S['ev']}/verify").status_code == 404
    assert g(AUTH, f"/investigations/{inv}").status_code == 200
    assert g(AUTH, "/investigations").status_code == 200
    assert p(AUTH, f"/investigations/{inv}/status", "patch",
             json={"to_status": "ESCALATED", "reason": "auth try"}).status_code == 403
    assert p(AUTH, f"/investigations/{inv}/notes", json={"note_type": "REVIEW_NOTE", "note_text": "x"}).status_code == 403
    assert p(AUTH, "/investigations", json={"project_id": S["proj"]["id"], "title": "TEST_x",
                                           "reason_for_review": "xyz"}).status_code == 403
    for who in (IA1, MP, ADM):
        assert g(who, "/investigations").status_code == 403, who


def test_detail_shape():
    d = g(AUD, f"/investigations/{S['inv']}").json()["data"]
    for k in ("project", "assigned_reviewer", "risk_assessment", "notes", "status_history", "evidence",
              "ai_brief_draft", "allowed_transitions"):
        assert k in d, k
    assert any(e["id"] == S["ev"] for e in d["evidence"])


def test_audit_verify():
    for who in (AUD, AUTH, ADM):
        r = g(who, "/audit-events/verify")
        assert r.status_code == 200 and r.json()["data"]["valid"] is True, (who, r.text)
    for who in (MP, IA1):
        assert g(who, "/audit-events/verify").status_code == 403


def test_ai_brief_503():
    r = p(AUD, f"/investigations/{S['inv']}/ai-brief")
    print("AI brief:", r.status_code, r.text[:300])
    assert r.status_code == 503 and r.json()["error"]["code"] == "ANALYSIS_FAILED"


def test_outcome_and_closed():
    inv = S["inv"]
    r = p(AUD, f"/investigations/{inv}/outcome", json={"outcome": "NOT_SUBSTANTIATED", "decision_rationale": "   short     "})
    assert r.status_code == 422
    outcomes = None
    r = p(AUD, f"/investigations/{inv}/outcome", json={"outcome": "NOT_SUBSTANTIATED",
                                                      "decision_rationale": "TEST rationale long enough"})
    if r.status_code == 422:
        outcomes = r.text
    assert r.status_code == 200, (r.text, outcomes)
    d = r.json()["data"]
    assert d["investigation_status"] == "CLOSED" and d["closed_at"]
    after = g(AUD, f"/projects/{S['proj']['id']}").json()["data"]["project_status"]
    assert after == S["before_status"]
    assert p(AUD, f"/investigations/{inv}/notes", json={"note_type": "REVIEW_NOTE", "note_text": "x"}).status_code == 409
    assert p(AUD, f"/investigations/{inv}/assign", "patch", json={"assigned_reviewer_id": S["me"]}).status_code == 409
    assert p(AUD, f"/investigations/{inv}/status", "patch",
             json={"to_status": "UNDER_REVIEW", "reason": "reopen"}).status_code == 409
    assert p(AUD, f"/investigations/{inv}/outcome", json={"outcome": "NOT_SUBSTANTIATED",
                                                         "decision_rationale": "again again again"}).status_code == 409


# --- Reports
def test_reports():
    r = g(AUD, f"/reports/investigations/{S['inv']}")
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    for k in ("case_reference", "project", "reason_for_review", "detector_calculations", "evidence_examined",
              "missing_information", "reviewer_observations", "ai_draft", "human_conclusion", "reviewer", "timestamps"):
        assert k in d, k
    pdf = g(AUD, f"/reports/investigations/{S['inv']}", params={"format": "pdf"})
    assert pdf.status_code == 200 and pdf.headers["content-type"].startswith("application/pdf")
    assert pdf.content.startswith(b"%PDF")
    assert g(NB, f"/reports/investigations/{S['inv']}").status_code == 404
    csv = g(AUD, "/reports/risk-queue.csv")
    assert csv.status_code == 200
    lines = csv.text.splitlines()
    assert lines[0].startswith("# ")
    hdr = ("source_project_id,title,district_name,category,risk_band,overall_risk_score,coverage_score,status,"
           "scoring_config_version,triggered_signals,assessed_at,is_synthetic")
    assert hdr in lines[:3], lines[:3]
    print("CSV header lines:", lines[:2], "rows", len(lines))
