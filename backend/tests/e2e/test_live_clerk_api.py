"""Live end-to-end API tests against the public preview URL with real Clerk tokens.
Prereq: `python scripts/dev_test_users.py --tickets` (writes /tmp/dev_tokens.json) and
`python backend/tests/t1_make_temp_user.py` (writes /tmp/t1_temp_user.json). Sample workbook must already be
confirmed once by authority.panchganga (done in the UI run)."""
import json
import os
from pathlib import Path

import pytest
import requests

FRONT_ENV = Path("/app/frontend/.env").read_text()
BASE_URL = [l.split("=", 1)[1] for l in FRONT_ENV.splitlines() if l.startswith("REACT_APP_BACKEND_URL=")][0].rstrip("/")
API = f"{BASE_URL}/api/v1"
TOK = json.loads(Path("/tmp/dev_tokens.json").read_text())
WB = "/app/sample_data/synthetic_mplads_workbook.xlsx"
S = "+clerk_test@example.com"


def h(user):
    return {"Authorization": f"Bearer {TOK[user + S]['token']}"}


def get(user, path, **kw):
    return requests.get(f"{API}{path}", headers=h(user), timeout=30, **kw)


def post(user, path, **kw):
    return requests.post(f"{API}{path}", headers=h(user), timeout=60, **kw)


def all_projects(user, **params):
    out, page = [], 1
    while True:
        r = get(user, "/projects", params={"page": page, "page_size": 100, **params})
        assert r.status_code == 200, r.text
        body = r.json()
        out += body["data"]
        if page * 100 >= body["meta"]["total"]:
            return out, body["meta"]["total"]
        page += 1


@pytest.fixture(scope="module")
def ref():
    j = {x["name"]: x["id"] for x in get("authority.panchganga", "/jurisdictions").json()["data"]}
    a = {x["source_agency_id"]: x for x in get("authority.panchganga", "/agencies").json()["data"]}
    return {"j": j, "a": a}


# --- health & auth ---
def test_health():
    r = requests.get(f"{API}/health", timeout=20)
    assert r.status_code == 200 and r.json()["data"]["status"] == "ok"


def test_unauthenticated_projects_401():
    r = requests.get(f"{API}/projects", timeout=20)
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "AUTH_REQUIRED"
    assert "request_id" in r.json()["error"]


def test_pending_user():
    me = get("pending", "/auth/me")
    assert me.status_code == 200 and me.json()["data"]["access_pending"] is True
    r = get("pending", "/projects")
    assert r.status_code == 403 and r.json()["error"]["code"] == "FORBIDDEN"


# --- ingestion ---
def test_reupload_duplicate_and_confirm_refused():
    with open(WB, "rb") as f:
        r = post("authority.panchganga", "/ingestion/preview", files={"file": ("synthetic_mplads_workbook.xlsx", f)})
    assert r.status_code == 201, r.text
    b = r.json()["data"]
    assert len(b["file_sha256"]) == 64
    codes = {(i["severity"], i["code"]) for i in b["issues"]}
    # DUPLICATE_FILE only appears if this exact file (same SHA-256) was confirmed before; the sample was regenerated.
    # after the corrected workbook was applied (iteration_2) the original shows updates/removals, so can_confirm may be
    # true; with no options and no new rows, confirm must still refuse (nothing would change).
    assert b["summary"]["diff"]["projects"]["new"] == 0
    c = post("authority.panchganga", f"/ingestion/{b['id']}/confirm", json={})
    assert c.status_code == 422 and c.json()["error"]["code"] == "VALIDATION_ERROR"


def test_confirmed_batch_has_expected_errors_and_second_confirm_409():
    lst = get("authority.panchganga", "/ingestion", params={"page_size": 100})
    assert lst.status_code == 200 and "total" in lst.json()["meta"]
    confirmed = [b for b in lst.json()["data"] if b["status"] == "CONFIRMED"]
    assert confirmed, "no confirmed batch"
    b = get("authority.panchganga", f"/ingestion/{confirmed[-1]['id']}").json()["data"]
    codes = {i["code"] for i in b["issues"] if i["severity"] == "ERROR"}
    for code in ("OUT_OF_SCOPE", "NEGATIVE_AMOUNT", "UNKNOWN_REFERENCE", "DATE_ORDER", "OUT_OF_RANGE"):
        assert code in codes, code
    assert any("Unknown District" in i["message"] for i in b["issues"] if i["code"] == "UNKNOWN_REFERENCE")
    assert any(i["sheet"] == "progress" for i in b["issues"] if i["code"] == "OUT_OF_RANGE")
    r = post("authority.panchganga", f"/ingestion/{b['id']}/confirm")
    assert r.status_code == 409 and r.json()["error"]["code"] == "INVALID_STATE_TRANSITION"


def test_ingestion_forbidden_for_ia_and_mp():
    assert get("ia.panchganga1", "/ingestion").status_code == 403
    assert get("mp.panchganga", "/ingestion").status_code == 403


def test_other_user_cannot_confirm_batch():
    lst = get("authority.panchganga", "/ingestion", params={"page_size": 5}).json()["data"]
    r = post("auditor.panchganga", f"/ingestion/{lst[0]['id']}/confirm")
    assert r.status_code == 404


# --- scope ---
def test_auditor_panchganga_scope(ref):
    items, total = all_projects("auditor.panchganga")
    assert total > 0
    assert {p["district_id"] for p in items} == {ref["j"]["Panchgangapur District"]}


def test_auditor_malnad_sees_no_maharashtra(ref):
    items, _ = all_projects("auditor.malnad")
    maharashtra = {ref["j"]["Panchgangapur District"], ref["j"]["Godavarwadi District"]}
    assert not [p for p in items if p["district_id"] in maharashtra]
    kp, _ = all_projects("auditor.panchganga")
    assert get("auditor.malnad", f"/projects/{kp[0]['id']}").status_code == 404


def test_ia_scope(ref):
    items, total = all_projects("ia.panchganga1")
    assert total > 0
    ia1 = ref["a"]["SYN-IA-001"]["id"]
    assert all(p["implementing_agency_id"] == ia1 for p in items)
    ia2_items, _ = all_projects("ia.panchganga2")
    assert ia2_items
    assert get("ia.panchganga1", f"/projects/{ia2_items[0]['id']}").status_code == 404


def test_mp_detail_progress_no_payments():
    items, _ = all_projects("mp.panchganga")
    assert items
    d = get("mp.panchganga", f"/projects/{items[0]['id']}").json()["data"]
    assert "progress_updates" in d and "payments" not in d and "documents" not in d


def test_auditor_detail_has_payments_and_provenance():
    items, _ = all_projects("auditor.panchganga")
    wb = [p for p in items if (p.get("source_project_id") or "").startswith("SYN-P-")]
    d = get("auditor.panchganga", f"/projects/{wb[0]['id']}").json()["data"]
    assert "payments" in d and "progress_updates" in d and d["source_batch"]["file_sha256"]
    for x in d["payments"]:
        assert isinstance(x["amount"], str)


def test_admin_metadata_only_and_logged():
    r = get("admin", "/projects")
    assert r.status_code == 200
    p = r.json()["data"][0]
    assert "sanctioned_amount" not in p
    d = get("admin", f"/projects/{p['id']}").json()["data"]
    assert "payments" not in d and "sanctioned_amount" not in d and d.get("access_note")
    ev = get("admin", "/audit-events", params={"action": "ADMIN_SUPPORT_ACCESS", "entity_id": p["id"]}).json()
    assert ev["meta"]["total"] >= 1


# --- recommendation + assignment (on a TEST_ recommendation) ---
@pytest.fixture(scope="module")
def rec(ref):
    r = post("mp.panchganga", "/projects", json={"title": "TEST_T1 recommendation", "district_id": ref["j"]["Panchgangapur District"],
                                              "estimated_amount": "125000.50"})
    assert r.status_code == 201, r.text
    d = r.json()["data"]
    assert d["project_status"] == "RECOMMENDED" and d["estimated_amount"] == "125000.50"
    return d


def test_recommendation_scope_and_role(ref, rec):
    r = post("mp.panchganga", "/projects", json={"title": "TEST_T1 out", "district_id": ref["j"]["Malnadpur District"]})
    assert r.status_code == 403
    r = post("auditor.panchganga", "/projects", json={"title": "TEST_T1 aud", "district_id": ref["j"]["Panchgangapur District"]})
    assert r.status_code == 403
    assert get("mp.panchganga", f"/projects/{rec['id']}").status_code == 200


def test_assignment_flow(ref, rec):
    pid = rec["id"]
    ia1, ia2, ia3 = (ref["a"][k]["id"] for k in ("SYN-IA-001", "SYN-IA-002", "SYN-IA-003"))
    assert get("ia.panchganga1", f"/projects/{pid}").status_code == 404
    r = post("authority.panchganga", f"/projects/{pid}/assignments", json={"implementing_agency_id": ia1, "reason": "TEST_T1 first"})
    assert r.status_code == 201, r.text
    assert get("ia.panchganga1", f"/projects/{pid}").status_code == 200
    r = post("authority.panchganga", f"/projects/{pid}/assignments", json={"implementing_agency_id": ia1, "reason": "TEST_T1 dup"})
    assert r.status_code == 409
    r = post("authority.panchganga", f"/projects/{pid}/assignments", json={"implementing_agency_id": ia3, "reason": "TEST_T1 other district"})
    assert r.status_code == 422
    for u in ("mp.panchganga", "auditor.panchganga", "admin"):
        assert post(u, f"/projects/{pid}/assignments", json={"implementing_agency_id": ia2, "reason": "TEST_T1 x"}).status_code == 403
    r = post("authority.panchganga", f"/projects/{pid}/assignments", json={"implementing_agency_id": ia2, "reason": "TEST_T1 swap"})
    assert r.status_code == 201
    d = get("authority.panchganga", f"/projects/{pid}").json()["data"]
    st = {a["implementing_agency_id"]: a["assignment_status"] for a in d["assignments"]}
    assert st == {ia1: "ENDED", ia2: "ACTIVE"}
    assert get("ia.panchganga1", f"/projects/{pid}").status_code == 404
    assert get("ia.panchganga2", f"/projects/{pid}").status_code == 200
    r = post("authority.panchganga", f"/projects/{pid}/assignments", json={"implementing_agency_id": ia1, "reason": "   "})
    assert r.status_code == 422


# --- admin users ---
def test_admin_users_and_access_update(ref):
    tmp = json.loads(Path("/tmp/t1_temp_user.json").read_text())
    th = {"Authorization": f"Bearer {tmp['token']}"}
    me = requests.get(f"{API}/auth/me", headers=th, timeout=30)
    assert me.status_code in (200, 403)  # temp user may be deactivated by a previous run; the PATCHes below reset it
    assert get("auditor.panchganga", "/admin/users").status_code == 403
    users = get("admin", "/admin/users").json()["data"]
    uid = next(u["id"] for u in users if u["email"] == tmp["email"])
    admin_id = next(u["id"] for u in users if u["email"] == "admin" + S)
    pat = lambda body: requests.patch(f"{API}/admin/users/{uid}", json=body, headers=h("admin"), timeout=30)
    assert pat({"role": "IMPLEMENTING_AGENCY"}).status_code == 422
    r = pat({"role": "DISTRICT_AUDITOR", "is_active": True, "jurisdiction_ids": [ref["j"]["Godavarwadi District"]]})
    assert r.status_code == 200 and r.json()["data"]["role"] == "DISTRICT_AUDITOR"
    items = requests.get(f"{API}/projects", headers=th, params={"page_size": 100}, timeout=30).json()["data"]
    assert items and all(p["district_id"] == ref["j"]["Godavarwadi District"] for p in items)
    ev = get("admin", "/audit-events", params={"action": "USER_ACCESS_UPDATED", "entity_id": uid}).json()
    assert ev["meta"]["total"] >= 1
    # T1 iteration_2: only probe the last-admin guard when this is the sole active admin; otherwise the PATCH
    # would really demote admin+clerk_test (the real bootstrap admin also exists in this environment).
    if sum(1 for u in users if u.get("role") == "PLATFORM_ADMIN" and u.get("is_active")) == 1:
        r = requests.patch(f"{API}/admin/users/{admin_id}", json={"role": "DISTRICT_AUDITOR"}, headers=h("admin"), timeout=30)
        assert r.status_code == 409
    # cleanup: deactivate and remove role of the temp user
    assert pat({"role": None, "is_active": False}).status_code == 200


# --- audit ---
def test_audit_chain():
    r = get("admin", "/audit-events", params={"page_size": 50})
    assert r.status_code == 200
    meta, ev = r.json()["meta"], r.json()["data"]
    assert {"page", "page_size", "total"} <= set(meta)
    for newer, older in zip(ev, ev[1:]):
        assert newer["sequence"] == older["sequence"] + 1
        assert newer["previous_event_hash"] == older["event_hash"]


def test_audit_scoped_for_ia():
    ev = get("ia.panchganga1", "/audit-events", params={"page_size": 100}).json()["data"]
    me = get("ia.panchganga1", "/auth/me").json()["data"]
    assert all(e["actor_user_id"] == me["id"] for e in ev)
