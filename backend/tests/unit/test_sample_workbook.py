"""The synthetic sample workbook must exercise every detector branch (no database; pure ingestion + detector code)."""
from collections import defaultdict
from pathlib import Path

import pytest

from app.features.ingestion.reader import read_xlsx
from app.features.ingestion.validator import Context, validate
from app.features.risk_analysis.seed import DEMO_CONFIG, SYNTHETIC_BENCHMARKS
from app.features.risk_analysis.service import evaluate
from app.seed.reference_data import SYNTHETIC_AGENCIES, SYNTHETIC_STATES

WORKBOOK = Path(__file__).resolve().parents[3] / "sample_data" / "synthetic_mplads_workbook.xlsx"
CFG = {"version": DEMO_CONFIG["version"], "weights": DEMO_CONFIG["weights"], "parameters": DEMO_CONFIG["parameters"],
       "bands": DEMO_CONFIG["bands"], "min_coverage": DEMO_CONFIG["min_coverage"]}
DEADLINE_IDS = {"SYN-P-0058", "SYN-P-0059", "SYN-P-0060"}


@pytest.fixture(scope="module")
def loaded():
    sheets, ignored = read_xlsx(WORKBOOK.read_bytes())
    districts = {}
    for (state, _), dists in SYNTHETIC_STATES.items():
        for name, _ in dists:
            districts[(state.lower(), name.lower())] = f"jur:{name}"
    agencies = {a[0]: f"ia:{a[0]}" for a in SYNTHETIC_AGENCIES}
    ctx = Context(districts=districts, allowed_district_ids=set(districts.values()), existing_projects={},
                  existing_payment_ids=set(), existing_progress_ids=set(), existing_document_ids=set(),
                  existing_contractors={}, agencies=agencies)
    result = validate(sheets, ctx, ignored)
    return sheets, result


@pytest.fixture(scope="module")
def evaluated(loaded):
    _, result = loaded
    pdict, pays, progs, docs = {}, defaultdict(list), defaultdict(list), defaultdict(int)
    for r in result.accepted["projects"]:
        pid = r["source_project_id"]
        pdict[pid] = {"id": pid, "source_project_id": pid, "title": r["title"], "description": r["description"],
                      "category": r["category"], "district_id": r["district_id"], "sanctioned_amount": r["sanctioned_amount"],
                      "estimated_amount": r["estimated_amount"], "quantity": r["quantity"],
                      "unit_of_measure": r["unit_of_measure"], "latitude": r["latitude"], "longitude": r["longitude"],
                      "start_date": r["start_date"], "expected_end_date": r["expected_end_date"],
                      "project_status": r["project_status"], "is_synthetic": True}
    for r in result.accepted["payments"]:
        pays[r["source_project_id"]].append({
            "id": r["source_payment_id"], "project_id": r["source_project_id"], "amount": r["amount"],
            "payment_date": r["payment_date"], "contractor_id": r["source_contractor_id"],
            "contractor_source_id": r["source_contractor_id"], "payment_stage": r["payment_stage"]})
    for r in result.accepted["progress"]:
        progs[r["source_project_id"]].append({
            "id": r["source_progress_id"], "reported_physical_progress": r["reported_physical_progress"],
            "progress_date": r["progress_date"], "verification_status": r["verification_status"]})
    for r in result.accepted["documents"]:
        docs[r["source_project_id"]] += 1
    seeded = {(c.lower(), u.lower()): rate for c, u, rate in SYNTHETIC_BENCHMARKS}
    benchmarks = {}
    for pid, p in pdict.items():
        rate = seeded.get(((p["category"] or "").lower(), (p["unit_of_measure"] or "").lower()))
        benchmarks[pid] = ({"id": "bm-demo", "unit_rate": rate, "source_label": "synthetic demo benchmark",
                            "is_synthetic": True} if rate else None)
    return pdict, {pid: evaluate(pid, pdict, pays, progs, docs, benchmarks, CFG) for pid in pdict}, pays


def _detector(res, name):
    return next(o for o in res["outputs"] if o.detector_type == name)


def test_exactly_three_deliberate_error_rows_fail(loaded):
    sheets, result = loaded
    rejected = {i["row"] for i in result.issues if i["severity"] == "ERROR" and i["sheet"] == "projects"}
    ids = {r.values["project_id"] for r in sheets["projects"].rows if r.number in rejected}
    assert ids == DEADLINE_IDS
    assert not [i for i in result.issues if i["severity"] == "ERROR" and i["sheet"] != "projects"]
    assert result.sheet_stats["projects"]["rejected"] == 3
    assert sum(s["rejected"] for s in result.sheet_stats.values()) == 3


def test_agencies_belong_to_project_district(loaded):
    sheets, _ = loaded
    agency_district = {a[0]: a[2] for a in SYNTHETIC_AGENCIES}
    for r in sheets["projects"].rows:
        if r.values["project_id"] in DEADLINE_IDS:
            continue
        assert r.values["implementing_agency_id"], r.values["project_id"]
        assert agency_district[r.values["implementing_agency_id"]] == r.values["district"], r.values["project_id"]


def test_everything_is_labelled_synthetic(loaded):
    sheets, _ = loaded
    assert all(str(r.values["project_id"]).startswith("SYN-") for r in sheets["projects"].rows)
    assert all("synthetic" in r.values["title"].lower() for r in sheets["projects"].rows)


def test_peer_iqr_fires_without_benchmark(evaluated):
    pdict, results, _ = evaluated
    peers = [p for p in pdict.values() if p["category"] == "Education" and p["unit_of_measure"] == "sqm"
             and p["district_id"] == "jur:Panchgangapur District"]
    assert len(peers) >= 7
    fired = [(pid, _detector(results[pid], "COST_OUTLIER")) for pid in (p["id"] for p in peers)]
    assert all(d.calculation_metadata["method"] == "PEER_IQR" for _, d in fired)
    high = [pid for pid, d in fired if d.normalised_score >= 50]
    assert 1 <= len(high) <= 2, high


def test_duplicate_scope_nearby_pair_scores_high_without_cap(evaluated):
    _, results, _ = evaluated
    for pid in ("SYN-P-0015", "SYN-P-0016"):
        d = _detector(results[pid], "DUPLICATE_SCOPE")
        assert d.available and d.normalised_score >= 50, d.normalised_score
        assert d.calculation_metadata["far_apart_capped"] is False
        assert d.raw_metric["distance_km"] < 1.5
        assert d.raw_metric["matched_source_project_id"] in ("SYN-P-0015", "SYN-P-0016")
    far = _detector(results["SYN-P-0017"], "DUPLICATE_SCOPE")
    assert far.calculation_metadata["far_apart_capped"] is True and far.normalised_score <= 20


def test_contractor_concentration_fires_with_dominant_share(evaluated):
    _, results, _ = evaluated
    hits = [_detector(results[f"SYN-P-{i:04d}"], "CONTRACTOR_CONCENTRATION") for i in range(7, 15)]
    top = max((h for h in hits if h.available), key=lambda h: h.normalised_score)
    assert top.normalised_score >= 25
    assert top.raw_metric["contractor_value_share"] >= 0.65


def test_payment_progress_gap_stale_and_staged(evaluated):
    _, results, _ = evaluated
    for pid in ("SYN-P-0018", "SYN-P-0019"):
        d = _detector(results[pid], "PAYMENT_PROGRESS_GAP")
        assert d.available and d.normalised_score >= 50 and d.confidence == "MEDIUM"
    stale = _detector(results["SYN-P-0020"], "PAYMENT_PROGRESS_GAP")
    assert stale.available and stale.confidence == "LOW"
    assert any("more than 180 days" in c for c in stale.calculation_metadata["caveats"])
    staged = _detector(results["SYN-P-0021"], "PAYMENT_PROGRESS_GAP")
    assert staged.available and staged.normalised_score < 25
    assert {p["payment_stage"] for p in evaluated[2]["SYN-P-0021"]} <= {"Advance", "First running bill"}


def test_incomplete_rows_are_insufficient_data(evaluated):
    _, results, _ = evaluated
    for pid in ("SYN-P-0022", "SYN-P-0023"):
        c = results[pid]["composite"]
        assert c["status"] == "INSUFFICIENT_DATA" and c["risk_band"] == "NOT_ASSESSED", c
    assert any(r["composite"]["risk_band"] in ("HIGH", "CRITICAL") for r in results.values())


def test_generator_is_deterministic():
    import importlib.util
    spec = importlib.util.spec_from_file_location("gen", Path(__file__).resolve().parents[3] / "scripts" /
                                                  "generate_sample_workbook.py")
    gen = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(gen)
    assert gen.random.Random(2026).random() == gen.random.Random(2026).random()
