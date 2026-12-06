from datetime import date
from decimal import Decimal

import pytest

from app.features.risk_analysis.benchmark_engine import (NO_INDEX_CAVEAT, adjust_peers, match_benchmark, peer_stats,
                                                         period_of, resolve)
from app.features.risk_analysis.detectors import cost_outlier
from app.features.risk_analysis.scoring.config_validation import (validate_bands, validate_config, validate_min_coverage,
                                                                  validate_weights)
from app.features.risk_analysis.seed import DEMO_CONFIG, synthetic_index_value

P, B = DEMO_CONFIG["parameters"], DEMO_CONFIG["bands"]


def proj(i, amount=100000, district="d1", start=date(2025, 5, 1), spec=None, **o):
    base = {"id": f"p{i}", "category": "Hall", "district_id": district, "sanctioned_amount": Decimal(str(amount)),
            "quantity": Decimal("100"), "unit_of_measure": "sqm", "start_date": start,
            "specifications": {"specification_key": spec} if spec else None}
    base.update(o)
    return base


def ref(i="b1", rate=1000, district=None, spec=None, valid_from=date(2024, 1, 1), valid_to=None, synthetic=True):
    return {"id": i, "category": "Hall", "unit_of_measure": "sqm", "district_id": district, "specification_key": spec,
            "reference_code": None, "unit_rate": Decimal(str(rate)), "valid_from": valid_from, "valid_to": valid_to,
            "source_label": "SYNTHETIC", "is_synthetic": synthetic}


def idx(year, q, value, name="CCI", category=""):
    return {"index_name": name, "category": category, "period_year": year, "period_quarter": q, "index_value": value}


def peers(n, base=100000, district="d1", start=date(2025, 5, 1), prefix="q"):
    return [proj(f"{prefix}{k}", base + k * 1000, district, start) for k in range(n)]


# ---- tier 1 ---------------------------------------------------------------------------------------------------
def test_benchmark_specificity_ranking():
    p = proj(0, spec="spec-a")
    refs = [ref("general"), ref("spec", spec="spec-a"), ref("dist", district="d1"),
            ref("dist_spec", district="d1", spec="spec-a"), ref("other_dist", district="d9", spec="spec-a")]
    assert match_benchmark(refs, p)["id"] == "dist_spec"
    assert match_benchmark(refs[:4:2], p)["id"] == "dist"  # general + district
    assert match_benchmark([refs[0], refs[1]], p)["match_level"] == "SPECIFICATION"
    assert match_benchmark([refs[0]], p)["match_level"] == "CATEGORY_UNIT"


def test_benchmark_spec_ref_ignored_without_project_spec_and_validity_window():
    assert match_benchmark([ref("s", spec="spec-a")], proj(0)) is None
    assert match_benchmark([ref("old", valid_to=date(2024, 12, 31))], proj(0)) is None
    assert match_benchmark([ref("new", valid_from=date(2026, 1, 1))], proj(0)) is None
    assert match_benchmark([ref("a"), ref("b", valid_from=date(2025, 1, 1))], proj(0))["id"] == "b"


def test_tier1_wins_over_peers_and_records_metadata():
    bm = match_benchmark([ref(rate=1000)], proj(0))
    out = cost_outlier.detect(proj(0, 150000), peers(12), bm, P, B)
    assert out.normalised_score == 50 and out.raw_metric["tier"] == 1
    assert out.calculation_metadata["method"] == "BENCHMARK" and out.calculation_metadata["benchmark_match"] == "CATEGORY_UNIT"
    assert any(NO_INDEX_CAVEAT in c for c in out.calculation_metadata["caveats"])


# ---- IQR math -------------------------------------------------------------------------------------------------
def test_iqr_threshold_math():
    s = peer_stats([10, 20, 30, 40, 50], 1.5)
    assert (s["q1"], s["median"], s["q3"], s["iqr"], s["threshold"], s["n"]) == (20, 30, 40, 20, 70, 5)
    assert peer_stats([5, 5, 5, 5, 5], 1.5)["threshold"] == 5


def test_tier2_metadata_fields():
    out = cost_outlier.detect(proj(0, 100000), peers(6), None, P, B)
    rm, cm = out.raw_metric, out.calculation_metadata
    assert rm["tier"] == 2 and rm["sample_size"] == rm["peer_count"] == 6
    assert rm["peer_iqr"] == pytest.approx(rm["peer_q3"] - rm["peer_q1"], abs=0.02)
    assert rm["upper_threshold"] == pytest.approx(rm["peer_q3"] + 1.5 * rm["peer_iqr"], abs=0.05)
    assert cm["method"] == "PEER_IQR" and cm["peer_scope"] == "DISTRICT" and out.confidence == "LOW"
    assert cm["price_index"]["applied"] is False and any(NO_INDEX_CAVEAT in c for c in cm["caveats"])


def test_tier2_medium_confidence_with_many_peers():
    assert cost_outlier.detect(proj(0), peers(12), None, P, B).confidence == "MEDIUM"


# ---- fallbacks ------------------------------------------------------------------------------------------------
def test_tier3_regional_fallback_is_low_confidence_with_caveat():
    regional = peers(8, district="d2", prefix="r")
    out = cost_outlier.detect(proj(0), peers(2), None, P, B, regional)
    assert out.available and out.raw_metric["tier"] == 3 and out.confidence == "LOW"
    assert out.calculation_metadata["method"] == "REGIONAL_PEER_IQR" and out.calculation_metadata["peer_scope"] == "STATE"
    assert any("regional" in c.lower() for c in out.calculation_metadata["caveats"])


def test_unavailable_when_no_tier_qualifies_not_zero():
    out = cost_outlier.detect(proj(0), peers(2), None, P, B, peers(2, district="d2", prefix="r"))
    assert not out.available and out.normalised_score is None
    assert [t["tier"] for t in out.calculation_metadata["tiers_attempted"]] == [2, 3]
    assert out.calculation_metadata["caveats"]


def test_spec_matched_peers_preferred_when_enough():
    spec_peers = [proj(f"s{k}", 200000 + k * 1000, spec="spec-a") for k in range(5)]
    b = resolve(proj(0, spec="spec-a"), None, spec_peers + peers(6), None, None, P)
    assert b["tier"] == 2 and b["spec_matched"] and b["stats"]["n"] == 5
    few = resolve(proj(0, spec="spec-a"), None, spec_peers[:2] + peers(6), None, None, P)
    assert not few["spec_matched"] and few["stats"]["n"] == 8
    assert any("specifications were not compared" in c for c in few["caveats"])


def test_project_itself_excluded_from_peers():
    b = resolve(proj(0), None, [proj(0)] + peers(4), None, None, P)
    assert b["tier"] is None


# ---- price index ----------------------------------------------------------------------------------------------
def test_period_of():
    assert period_of(date(2025, 1, 31)) == (2025, 1) and period_of(date(2025, 12, 1)) == (2025, 4)


def test_index_ratio_adjusts_historical_cost():
    hist = [proj(f"h{k}", 100000, start=date(2023, 2, 1)) for k in range(5)]
    costs, info = adjust_peers(hist, proj(0, start=date(2025, 5, 1)), [idx(2023, 1, 100.0), idx(2025, 2, 120.0)])
    assert costs == pytest.approx([1200.0] * 5)
    assert info["applied"] and info["index_ratio"] == pytest.approx(1.2) and info["peers_adjusted"] == 5
    assert info["target_period"] == "2025-Q2"


def test_annual_index_row_used_when_quarter_missing():
    costs, info = adjust_peers([proj("h", 100000, start=date(2023, 8, 1))], proj(0), [idx(2023, 0, 100.0), idx(2025, 2, 110.0)])
    assert info["applied"] and costs == pytest.approx([1100.0])


def test_no_adjustment_when_index_missing_and_disclosed():
    hist = [proj(f"h{k}", 100000, start=date(2023, 2, 1)) for k in range(5)]
    costs, info = adjust_peers(hist, proj(0), [idx(2025, 2, 120.0)])
    assert not info["applied"] and costs == pytest.approx([1000.0] * 5)
    b = resolve(proj(0), None, hist, None, [idx(2025, 2, 120.0)], P)
    assert any(c.startswith(NO_INDEX_CAVEAT) for c in b["caveats"])


def test_partial_adjustment_disclosed_and_category_series_preferred():
    hist = [proj("a", 100000, start=date(2023, 2, 1)), proj("b", 100000, start=date(2021, 2, 1))]
    indices = [idx(2023, 1, 100.0), idx(2025, 2, 150.0), idx(2023, 1, 100.0, "HallCCI", "Hall"), idx(2025, 2, 110.0, "HallCCI", "Hall")]
    costs, info = adjust_peers(hist, proj(0), indices)
    assert info["index_name"] == "HallCCI" and info["peers_adjusted"] == 1 and info["peers_total"] == 2
    assert costs == pytest.approx([1100.0, 1000.0])


def test_index_changes_detector_result_deterministically():
    hist = [proj(f"h{k}", 100000 + k * 1000, start=date(2023, 2, 1)) for k in range(6)]
    p0 = proj(0, 120000)
    a = cost_outlier.detect(p0, hist, None, P, B, None, [idx(2023, 1, 100.0), idx(2025, 2, 120.0)])
    b = cost_outlier.detect(p0, hist, None, P, B, None, [idx(2023, 1, 100.0), idx(2025, 2, 120.0)])
    plain = cost_outlier.detect(p0, hist, None, P, B)
    assert a.as_dict() == b.as_dict()
    assert a.raw_metric["index_ratio"] == pytest.approx(1.2) and a.normalised_score < plain.normalised_score


def test_synthetic_index_series_is_deterministic_and_increasing():
    assert synthetic_index_value(2022, 1) == Decimal("100.0000")
    assert synthetic_index_value(2024, 3) > synthetic_index_value(2024, 2) > 0


# ---- config validation ----------------------------------------------------------------------------------------
def test_weights_validation():
    assert validate_weights(DEMO_CONFIG["weights"]) == []
    assert validate_weights({k: 0.25 for k in DEMO_CONFIG["weights"]}) == []
    assert validate_weights({**DEMO_CONFIG["weights"], "COST_OUTLIER": 50})
    assert validate_weights({"COST_OUTLIER": 100})
    assert validate_weights({**DEMO_CONFIG["weights"], "COST_OUTLIER": -5, "PAYMENT_PROGRESS_GAP": 70})


def test_min_coverage_and_bands_validation():
    assert validate_min_coverage(0) == [] and validate_min_coverage(1) == [] and validate_min_coverage(0.5) == []
    assert validate_min_coverage(1.1) and validate_min_coverage(-0.1) and validate_min_coverage("x")
    assert validate_bands(B) == []
    assert validate_bands([{"band": "WRONG", "min": 0, "max": 10}]) and validate_bands([{"band": "LOW", "min": 50, "max": 10}])
    assert validate_config(DEMO_CONFIG["weights"], 0.5, B, DEMO_CONFIG["parameters"]) == []
    assert validate_config(DEMO_CONFIG["weights"], 0.5, B, {"iqr_k": 0})


def test_bands_strict_validation():
    from app.features.risk_analysis.scoring.config_validation import validate_parameters
    assert validate_bands(B) == []  # seeded demo-v2 (24.99 -> 25) still valid
    assert validate_bands(B[:3]) and validate_bands(list(reversed(B))) and validate_bands(B + [B[0]])
    assert validate_bands([{**B[0], "min": 1}] + B[1:])
    assert validate_bands(B[:3] + [{**B[3], "max": 90}])
    assert validate_bands([B[0], {**B[1], "min": 20}] + B[2:])  # overlap
    assert validate_bands([B[0], {**B[1], "min": 40}] + B[2:])  # gap
    assert validate_parameters(DEMO_CONFIG["parameters"]) == []


def test_parameters_type_checks():
    from app.features.risk_analysis.scoring.config_validation import validate_parameters
    for bad in ({"gap_tolerance": "x"}, {"radius_km": 0}, {"far_multiplier": None}, {"min_cohort_projects": 1.5},
                {"duplicate_weights": [1]}, {"duplicate_weights": {"text": 1}}, {"duplicate_weights": {**DEMO_CONFIG["parameters"]["duplicate_weights"], "geo": "a"}},
                {"stale_progress_days": True}, {"gap_full_score": -1}):
        assert validate_parameters(bad), bad
    assert validate_parameters({"gap_tolerance": 0}) == []


def test_tier3_caveat_wording():
    b = resolve(proj(0), None, peers(1), peers(8, district="d2", prefix="r"), None, P)
    assert any("including this district" in c for c in b["caveats"])
