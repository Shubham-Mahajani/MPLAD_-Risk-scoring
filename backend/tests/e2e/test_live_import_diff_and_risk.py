"""Live e2e (iteration_2): Import Diff (preview/confirm options/stale 409/versions/audit) and Risk engine + queue.
Prereq: `python scripts/dev_test_users.py --tickets`. Order-dependent (module state). The diff section mutates the
synthetic sample data exactly as the briefing requested (SYN-P-0061 created, SYN-P-0001 updated, SYN-P-0005 withdrawn);
it skips itself if the corrected workbook was already applied."""
import json
from pathlib import Path

import pytest
import requests

FRONT_ENV = Path("/app/frontend/.env").read_text()
BASE_URL = [l.split("=", 1)[1] for l in FRONT_ENV.splitlines() if l.startswith("REACT_APP_BACKEND_URL=")][0].rstrip("/")
API = f"{BASE_URL}/api/v1"
TOK = json.loads(Path("/tmp/dev_tokens.json").read_text())
WB = "/app/sample_data/synthetic_mplads_workbook.xlsx"
WB2 = "/app/sample_data/synthetic_mplads_workbook_corrected.xlsx"
S = "+clerk_test@example.com"
STATE = {}


def h(u):
    return {"Authorization": f"Bearer {TOK[u + S]['token']}"}


def get(u, path, **kw):
    return requests.get(f"{API}{path}", headers=h(u), timeout=60, **kw)


def post(u, path, **kw):
    return requests.post(f"{API}{path}", headers=h(u), timeout=120, **kw)


def preview(path, user="authority.panchganga"):
    with open(path, "rb") as f:
        r = post(user, "/ingestion/preview", files={"file": (Path(path).name, f)})
    assert r.status_code == 201, r.text
    return r.json()["data"]


def find(src, status=None, user="authority.panchganga"):
    params = {"q": src, "page_size": 50}
    if status:
        params["record_status"] = status
    r = get(user, "/projects", params=params)
    assert r.status_code == 200, r.text
    return [p for p in r.json()["data"] if p["source_project_id"] == src]


# ---------- Import diff ----------
@pytest.fixture(scope="module", autouse=True)
def precondition():
    STATE["already_applied"] = bool(find("SYN-P-0061")) or bool(find("SYN-P-0005", "WITHDRAWN"))


def needs_fresh():
    if STATE["already_applied"]:
        pytest.skip("Corrected workbook already applied in this DB; diff mutation tests not repeatable")


def test_health_and_data_present():
    r = requests.get(f"{API}/health", timeout=20)
    assert r.status_code == 200 and r.json()["data"]["status"] == "ok"
    r = get("authority.panchganga", "/projects", params={"page_size": 100})
    assert r.json()["meta"]["total"] >= 29
    assert len([p for p in r.json()["data"] if p["source_project_id"].startswith("SYN-P-")]) >= 29


def test_original_reupload_all_unchanged():
    needs_fresh()
    b = preview(WB)
    for sheet, c in b["summary"]["diff"].items():
        assert c["new"] == 0 and c["updated"] == 0 and c["removed"] == 0, (sheet, c)
    assert b["summary"]["diff"]["projects"]["unchanged"] >= 29
    assert b["summary"]["can_confirm"] is False


def test_corrected_preview_counts_and_field_changes():
    needs_fresh()
    b = preview(WB2)
    d = b["summary"]["diff"]
    assert d["projects"]["new"] == 1 and d["projects"]["updated"] == 1 and d["projects"]["removed"] == 1, d
    assert d["payments"]["updated"] == 1, d
    assert b["summary"]["can_confirm"] is True
    dd = b["diff"]["projects"]
    assert [e["source_id"] for e in dd["new"]] == ["SYN-P-0061"]
    assert [e["source_id"] for e in dd["removed"]] == ["SYN-P-0005"]
    upd = dd["updated"][0]
    assert upd["source_id"] == "SYN-P-0001"
    ch = {c["field"]: c for c in upd["changes"]}
    assert "sanctioned_amount" in ch and set(ch["sanctioned_amount"]) == {"field", "current", "incoming"}
    STATE["incoming_sanctioned"] = ch["sanctioned_amount"]["incoming"]
    STATE["orig_sanctioned"] = ch["sanctioned_amount"]["current"]
    STATE["batch_noopt"] = b["id"]


def test_confirm_without_options_only_creates():
    needs_fresh()
    r = post("authority.panchganga", f"/ingestion/{STATE['batch_noopt']}/confirm", json={})
    assert r.status_code == 200, r.text
    created = r.json()["data"]["summary"]["created"]
    assert created["projects"] == 1 and created["updated"] == 0 and created["withdrawn"] == 0, created
    assert find("SYN-P-0061")
    p1 = find("SYN-P-0001")[0]
    assert p1["version"] == 1 and p1["sanctioned_amount"] == STATE["orig_sanctioned"]
    assert find("SYN-P-0005") and find("SYN-P-0005")[0]["record_status"] == "ACTIVE"


def test_stale_preview_409_and_withdraw_missing():
    # withdraw only here; apply_updates is exercised through the UI (apply-updates-checkbox) afterwards
    needs_fresh()
    a, b = preview(WB2), preview(WB2)
    assert a["summary"]["diff"]["projects"]["new"] == 0 and a["summary"]["diff"]["projects"]["updated"] == 1
    r = post("authority.panchganga", f"/ingestion/{a['id']}/confirm", json={"withdraw_missing": True})
    assert r.status_code == 200, r.text
    created = r.json()["data"]["summary"]["created"]
    assert created["updated"] == 0 and created["withdrawn"] == 1, created
    r2 = post("authority.panchganga", f"/ingestion/{b['id']}/confirm", json={"withdraw_missing": True})
    assert r2.status_code == 409 and r2.json()["error"]["code"] == "INVALID_STATE_TRANSITION", r2.text
    Path("/tmp/t1_state.json").write_text(json.dumps(STATE))


# ---- run after the UI applied updates (apply-updates-checkbox) ----
def test_updates_versioned_and_withdrawn_hidden():
    STATE.update(json.loads(Path("/tmp/t1_state.json").read_text()))
    p1 = find("SYN-P-0001")[0]
    from decimal import Decimal
    assert p1["version"] == 2 and Decimal(p1["sanctioned_amount"]) == Decimal(str(STATE["incoming_sanctioned"]))
    assert not find("SYN-P-0005")
    w = find("SYN-P-0005", "WITHDRAWN")
    assert w and w[0]["record_status"] == "WITHDRAWN"
    STATE["p1"], STATE["p5"] = p1["id"], w[0]["id"]
    d = get("authority.panchganga", f"/projects/{w[0]['id']}")
    assert d.status_code == 200 and d.json()["data"]["record_status"] == "WITHDRAWN"


def test_import_audit_events():
    for action, eid in (("RECORD_UPDATED_BY_IMPORT", STATE["p1"]), ("RECORD_WITHDRAWN_BY_IMPORT", STATE["p5"])):
        ev = get("admin", "/audit-events", params={"action": action, "entity_id": eid}).json()
        assert ev["meta"]["total"] >= 1, action
        assert ev["data"][0]["entity_id"] == eid


def test_corrected_reupload_now_unchanged():
    b = preview(WB2)
    for sheet, c in b["summary"]["diff"].items():
        assert c["new"] == 0 and c["updated"] == 0 and c["removed"] == 0, (sheet, c)
    assert b["summary"]["can_confirm"] is False


# ---------- Risk engine ----------
def test_run_permissions():
    for u in ("authority.panchganga", "mp.panchganga", "ia.panchganga1"):
        r = post(u, "/risk-assessments", json={})
        assert r.status_code == 403, (u, r.status_code)


def test_auditor_run():
    r = post("auditor.panchganga", "/risk-assessments", json={})
    assert r.status_code == 201, r.text
    d = r.json()["data"]
    total = get("auditor.panchganga", "/projects", params={"page_size": 1}).json()["meta"]["total"]
    assert d["assessed"] == total and d["assessed"] > 0 and d["scoring_config_version"] == "demo-v2"
    STATE["run1"] = d


def test_queue_permissions():
    for u in ("auditor.panchganga", "authority.panchganga"):
        assert get(u, "/risk-queue").status_code == 200, u
    for u in ("mp.panchganga", "ia.panchganga1", "admin"):
        assert get(u, "/risk-queue").status_code == 403, u


def all_queue(u, **params):
    out, page = [], 1
    while True:
        r = get(u, "/risk-queue", params={"page": page, "page_size": 100, **params})
        assert r.status_code == 200, r.text
        out += r.json()["data"]
        if page * 100 >= r.json()["meta"]["total"]:
            return out
        page += 1


def test_queue_items_shape_and_order():
    items = all_queue("auditor.panchganga")
    assert len(items) == STATE["run1"]["assessed"]
    for it in items:
        assert len(it["detectors"]) == 4
        assert {d["detector_type"] for d in it["detectors"]} == {"COST_OUTLIER", "PAYMENT_PROGRESS_GAP", "DUPLICATE_SCOPE",
                                                                 "CONTRACTOR_CONCENTRATION"}
        for d in it["detectors"]:
            if not d["available"]:
                assert d["normalised_score"] is None
        STATE.setdefault("types", {"cov": type(it["coverage_score"]).__name__, "score": type(it["overall_risk_score"]).__name__,
                                   "dc": type(it["data_completeness"]["score"]).__name__})
        assert 0 <= float(it["coverage_score"]) <= 1
        assert "score" in it["data_completeness"]
        assert isinstance(it["triggered_signals"], list) and isinstance(it["limitations"], list)
        assert it["review_priority"] and it["scoring_config_version"] == "demo-v2"
        assert it["project"]["source_project_id"] != "SYN-P-0005"
    seen_insufficient = False
    prev = None
    for it in items:
        if it["status"] == "INSUFFICIENT_DATA":
            seen_insufficient = True
            continue
        assert not seen_insufficient, "COMPLETED item after INSUFFICIENT_DATA"
        if prev is not None:
            assert float(it["overall_risk_score"]) <= prev
        prev = float(it["overall_risk_score"])
    STATE["queue"] = items
    print("TYPES", STATE["types"], "statuses", {i["status"] for i in items}, "bands", sorted({i["risk_band"] for i in items}))


def test_band_filter():
    band = STATE["queue"][0]["risk_band"]
    items = all_queue("auditor.panchganga", risk_band=band)
    assert items and all(i["risk_band"] == band for i in items)


def test_malnad_isolation():
    items = all_queue("auditor.malnad")
    kids = {i["project"]["id"] for i in STATE["queue"]}
    assert not [i for i in items if i["project"]["id"] in kids]
    r = get("auditor.malnad", f"/risk-assessments/{STATE['queue'][0]['id']}")
    assert r.status_code == 404
    assert get("auditor.panchganga", f"/risk-assessments/{STATE['queue'][0]['id']}").status_code == 200


def test_rerun_increments_version_same_hash():
    before = {i["project_id"]: i for i in STATE["queue"]}
    r = post("auditor.panchganga", "/risk-assessments", json={})
    assert r.status_code == 201
    after = {i["project_id"]: i for i in all_queue("auditor.panchganga")}
    for pid, a in before.items():
        assert after[pid]["assessment_version"] == a["assessment_version"] + 1
        assert after[pid]["input_snapshot_hash"] == a["input_snapshot_hash"]
        assert after[pid]["overall_risk_score"] == a["overall_risk_score"]


def test_project_detail_risk_visibility():
    pid = STATE["queue"][0]["project_id"]
    d = get("auditor.panchganga", f"/projects/{pid}").json()["data"]
    assert d["latest_assessment"] and len(d["latest_assessment"]["detectors"]) == 4
    assert "latest_assessment" in get("authority.panchganga", f"/projects/{pid}").json()["data"]
    mp = get("mp.panchganga", f"/projects/{pid}")
    if mp.status_code == 200:
        assert "latest_assessment" not in mp.json()["data"]


def test_admin_can_run_synthetic():
    r = post("admin", "/risk-assessments", json={"project_ids": [STATE["queue"][0]["project_id"]]})
    assert r.status_code == 201, r.text
    assert r.json()["data"]["assessed"] == 1
