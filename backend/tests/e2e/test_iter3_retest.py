"""Live e2e retest (iteration_3): concurrency (risk run + ingestion confirm), latency, numeric score types,
queue weights, scope regression, import diff preview of corrected workbook. Non-mutating except risk re-runs
(new assessment versions) and preview batches. Prereq: `python scripts/dev_test_users.py --tickets`."""
import json
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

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
    return requests.get(f"{API}{path}", headers=h(u), timeout=90, **kw)


def post(u, path, **kw):
    return requests.post(f"{API}{path}", headers=h(u), timeout=180, **kw)


def all_queue(u, **params):
    out, page = [], 1
    while True:
        r = get(u, "/risk-queue", params={"page": page, "page_size": 100, **params})
        assert r.status_code == 200, r.text
        out += r.json()["data"]
        if page * 100 >= r.json()["meta"]["total"]:
            return out, r.json()["meta"]["total"]
        page += 1


def preview(path, user="authority.panchganga"):
    with open(path, "rb") as f:
        r = post(user, "/ingestion/preview", files={"file": (Path(path).name, f)})
    assert r.status_code == 201, r.text
    return r.json()["data"]


# ---- Risk run concurrency (advisory lock) ----
def test_concurrent_runs_all_201():
    # malnad has no projects (422), so contend on the same Panchgangapur projects: 2x auditor + admin on one project
    pid = get("auditor.panchganga", "/risk-queue", params={"page_size": 1}).json()["data"][0]["project_id"]
    calls = [("auditor.panchganga", {}), ("auditor.panchganga", {}), ("admin", {"project_ids": [pid]})]
    with ThreadPoolExecutor(3) as ex:
        t0 = time.time()
        rs = list(ex.map(lambda c: post(c[0], "/risk-assessments", json=c[1]), calls))
        STATE["parallel_elapsed"] = time.time() - t0
    codes = [r.status_code for r in rs]
    print("parallel codes", codes, "elapsed", round(STATE["parallel_elapsed"], 1))
    assert codes == [201, 201, 201], [r.text[:300] for r in rs]
    STATE["panchganga_assessed"] = rs[0].json()["data"]["assessed"]


def test_single_latest_per_project_after_concurrency():
    items, total = all_queue("auditor.panchganga")
    pids = [i["project_id"] for i in items]
    assert len(pids) == len(set(pids)), "duplicate is_latest assessments"
    assert total == STATE["panchganga_assessed"]
    STATE["queue"] = items


# ---- Latency ----
def test_run_latency():
    t0 = time.time()
    r = post("auditor.panchganga", "/risk-assessments", json={})
    el = time.time() - t0
    print("run latency", round(el, 2))
    assert r.status_code == 201
    assert el < 12, el


def test_queue_latency():
    t0 = time.time()
    r = get("auditor.panchganga", "/risk-queue", params={"page_size": 25})
    el = time.time() - t0
    print("queue latency", round(el, 2))
    assert r.status_code == 200
    assert el < 4, el


# ---- Numeric types + weights ----
def test_scores_are_numbers_or_null():
    items, _ = all_queue("auditor.panchganga")
    for it in items:
        s = it["overall_risk_score"]
        assert s is None or isinstance(s, (int, float)), (type(s), s)
        if it["status"] == "INSUFFICIENT_DATA":
            assert it["risk_band"] == "NOT_ASSESSED"  # partial score retained by design (composite.py)
        assert isinstance(it["coverage_score"], (int, float))
        assert isinstance(it["data_completeness"]["score"], (int, float)), type(it["data_completeness"]["score"])
        for d in it["detectors"]:
            n = d["normalised_score"]
            if d["available"]:
                assert isinstance(n, (int, float)), (d["detector_type"], n)
            else:
                assert n is None
        assert it["weights"] and set(it["weights"]) == {"COST_OUTLIER", "PAYMENT_PROGRESS_GAP", "DUPLICATE_SCOPE",
                                                        "CONTRACTOR_CONCENTRATION"}, it.get("weights")
    w = items[0]["weights"]
    print("weights", w, "statuses", {i["status"] for i in items})


def test_detail_assessment_types():
    pid = STATE["queue"][0]["project_id"]
    a = get("auditor.panchganga", f"/projects/{pid}").json()["data"]["latest_assessment"]
    assert isinstance(a["coverage_score"], (int, float))
    assert a["overall_risk_score"] is None or isinstance(a["overall_risk_score"], (int, float))
    assert a["scoring_config"]["weights"]


# ---- Scope regression ----
def test_scope_filtering():
    items, _ = all_queue("auditor.panchganga")
    assert {i["project"]["district_name"] for i in items} == {"Panchgangapur District"}, {i["project"]["district_name"] for i in items}
    nb, _ = all_queue("auditor.malnad")
    assert not ({i["project_id"] for i in nb} & {i["project_id"] for i in items})
    for u in ("mp.panchganga", "ia.panchganga1", "admin"):
        assert get(u, "/risk-queue").status_code == 403, u


def test_withdrawn_not_in_queue():
    items, _ = all_queue("authority.panchganga")
    assert "SYN-P-0005" not in {i["project"]["source_project_id"] for i in items}


def test_duplicate_scope_far_apart_not_flagged():
    items, _ = all_queue("auditor.panchganga")
    flagged = []
    for it in items:
        d = next(x for x in it["detectors"] if x["detector_type"] == "DUPLICATE_SCOPE")
        if d["available"] and d["normalised_score"] and d["normalised_score"] >= 25:
            md = d["calculation_metadata"] or {}
            flagged.append((it["project"]["source_project_id"], d["normalised_score"], json.dumps(md)[:300]))
    print("DUP flagged", flagged)
    for _, _, md in flagged:
        m = json.loads(md) if md.endswith("}") else {}
        for match in m.get("matches", []) if isinstance(m, dict) else []:
            if "distance_m" in match and match["distance_m"] is not None:
                assert match["distance_m"] <= (m.get("radius_m") or 1000), match


# ---- Ingestion confirm concurrency (no 500) + diff preview regression ----
def test_corrected_preview_shows_unchanged_and_original_diff():
    b = preview(WB2)
    d = b["summary"]["diff"]["projects"]
    assert set(d) >= {"new", "updated", "unchanged", "removed"}, d
    assert d["new"] == 0 and d["updated"] == 0 and d["removed"] == 0 and d["unchanged"] >= 29, d
    assert b["summary"]["can_confirm"] is False
    o = preview(WB)
    od = o["summary"]["diff"]["projects"]
    print("original diff", od)
    assert od["updated"] >= 1
    STATE["orig_batch"] = o["id"]


def test_concurrent_confirm_no_500():
    # options {} -> nothing actionable (no new rows) -> expected 4xx for both; never 500. Non-mutating.
    bid = STATE["orig_batch"]
    with ThreadPoolExecutor(2) as ex:
        rs = list(ex.map(lambda _: post("authority.panchganga", f"/ingestion/{bid}/confirm", json={}), range(2)))
    codes = [r.status_code for r in rs]
    print("confirm codes", codes, [r.json().get("error", {}).get("code") for r in rs])
    assert all(400 <= c < 500 for c in codes), [r.text[:300] for r in rs]
