from datetime import date
from decimal import Decimal

from app.features.risk_analysis.detectors import contractor_concentration as cc
from app.features.risk_analysis.detectors import cost_outlier, duplicate_scope, payment_progress
from app.features.risk_analysis.scoring.composite import composite
from app.features.risk_analysis.seed import DEMO_CONFIG
from app.features.risk_analysis.service import evaluate

P, B, W = DEMO_CONFIG["parameters"], DEMO_CONFIG["bands"], DEMO_CONFIG["weights"]


def proj(i, **o):
    base = {"id": f"p{i}", "source_project_id": f"S-{i}", "title": f"Hall {i}", "description": "community hall",
            "category": "Hall", "district_id": "d1", "sanctioned_amount": Decimal("100000"), "quantity": Decimal("100"),
            "unit_of_measure": "sqm", "latitude": 10.0 + i, "longitude": 70.0, "start_date": date(2025, 1, 1),
            "expected_end_date": date(2025, 6, 1), "estimated_amount": None, "project_status": "IN_PROGRESS",
            "is_synthetic": True}
    base.update(o)
    return base


def pay(i, amount, d=date(2025, 3, 1), contractor="c1", project="p0"):
    return {"id": f"pay{i}", "project_id": project, "amount": Decimal(str(amount)), "payment_date": d,
            "contractor_id": contractor, "contractor_source_id": contractor}


def prog(pct, d=date(2025, 3, 1), status="VERIFIED", i=1):
    return {"id": f"prog{i}", "reported_physical_progress": Decimal(str(pct)), "progress_date": d, "verification_status": status}


def test_cost_peer_normal_and_outlier():
    peers = [proj(i, sanctioned_amount=Decimal(100000 + i * 1000)) for i in range(1, 7)]
    normal = cost_outlier.detect(proj(0), peers, None, P, B)
    assert normal.available and normal.normalised_score == 0 and normal.calculation_metadata["method"] == "PEER_IQR"
    high = cost_outlier.detect(proj(0, sanctioned_amount=Decimal("300000")), peers, None, P, B)
    assert high.normalised_score >= 50 and "above the peer upper threshold" in high.reason


def test_cost_benchmark_explained_and_labelled():
    bm = {"id": "bm1", "unit_rate": Decimal("1000"), "source_label": "SYNTHETIC DEMO BENCHMARK", "is_synthetic": True}
    out = cost_outlier.detect(proj(0, sanctioned_amount=Decimal("150000")), [], bm, P, B)
    assert out.normalised_score == 50 and "1.50×" in out.reason and out.confidence == "LOW"
    assert out.calculation_metadata["benchmark_synthetic"] is True


def test_cost_missing_benchmark_and_peers_is_unavailable_not_zero():
    out = cost_outlier.detect(proj(0), [proj(1)], None, P, B)
    assert not out.available and out.normalised_score is None
    assert not cost_outlier.detect(proj(0, quantity=None), [], None, P, B).available


def test_payment_gap_and_staged_payment():
    gap = payment_progress.detect(proj(0), [pay(1, 80000)], [prog(45)], P, B)
    assert round(gap.raw_metric["gap"], 2) == 0.35 and gap.normalised_score == 62.5
    staged = payment_progress.detect(proj(0), [pay(1, 20000)], [prog(15)], P, B)
    assert staged.normalised_score == 0 and "not materially ahead" in staged.reason


def test_payment_stale_or_missing_progress():
    stale = payment_progress.detect(proj(0), [pay(1, 50000, d=date(2025, 12, 1))], [prog(40, d=date(2025, 1, 1))], P, B)
    assert stale.confidence == "LOW"
    assert not payment_progress.detect(proj(0), [pay(1, 50000)], [], P, B).available


def test_duplicate_nearby_overlap_vs_far_text_match():
    near = proj(1, latitude=10.001, longitude=70.0)
    out = duplicate_scope.detect(proj(0, latitude=10.0), [near], P, B)
    assert out.normalised_score >= 75 and "Potential overlap" in out.reason
    far = proj(2, latitude=25.0, longitude=80.0)
    out2 = duplicate_scope.detect(proj(0, latitude=10.0), [far], P, B)
    assert out2.normalised_score <= P["far_score_cap"] and "far apart" in out2.reason


def test_concentration_small_cohort_and_missing_contractor():
    own = [pay(1, 1000, contractor="c1")]
    small = cc.detect(proj(0), own, {"district": own, "district_category": own}, {"district": 3, "district_category": 3}, P, B)
    assert not small.available and "at least 5" in small.reason
    none = cc.detect(proj(0), [pay(1, 1000, contractor=None)], {}, {"district": 9, "district_category": 9}, P, B)
    assert not none.available
    cohort = own + [pay(i, 1000, contractor="c1", project=f"p{i}") for i in range(2, 6)] + [pay(9, 100, contractor="c2", project="p9")]
    dom = cc.detect(proj(0), own, {"district": cohort, "district_category": cohort}, {"district": 6, "district_category": 6}, P, B)
    assert dom.available and dom.raw_metric["hhi"] > 0.8 and dom.normalised_score > 75


def test_all_unavailable_and_coverage():
    outs = [cost_outlier.detect(proj(0, quantity=None), [], None, P, B),
            payment_progress.detect(proj(0), [], [], P, B)]
    c = composite(outs, W, B, 0.5)
    assert c["overall_risk_score"] is None and c["status"] == "INSUFFICIENT_DATA" and c["coverage_score"] == 0


def test_repeatable_evaluation():
    pdict = {f"p{i}": proj(i) for i in range(6)}
    pays = {k: [pay(1, 50000, project=k)] for k in pdict}
    progs = {k: [prog(30)] for k in pdict}
    docs = {k: 0 for k in pdict}
    from collections import defaultdict
    args = (pdict, defaultdict(list, pays), defaultdict(list, progs), defaultdict(int, docs), {}, DEMO_CONFIG)
    a, b = evaluate("p0", *args), evaluate("p0", *args)
    assert a["snapshot_hash"] == b["snapshot_hash"] and a["composite"] == b["composite"]
    assert 0 <= a["completeness"]["score"] <= 1 and "estimated_amount" in a["completeness"]["missing"]
