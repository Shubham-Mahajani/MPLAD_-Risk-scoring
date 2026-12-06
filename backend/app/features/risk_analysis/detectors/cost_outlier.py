"""COST_OUTLIER: unit cost vs a labelled benchmark (tier 1), same-district peers (tier 2) or regional peers (tier 3),
with optional price-index time adjustment of historical peers. Pure; see benchmark_engine."""
from app.features.risk_analysis.benchmark_engine import resolve, unit_cost
from app.features.risk_analysis.detectors.common import DetectorOutput, band_for, clamp, r2, unavailable

TYPE, VERSION = "COST_OUTLIER", "1.1.0"
_unit_cost = unit_cost


def _peer_score(uc, median, q3, threshold):
    if uc <= median:
        return 0.0
    if uc <= q3:
        return 25 * (uc - median) / (q3 - median) if q3 > median else 0.0
    if uc <= threshold:
        return 25 + 25 * (uc - q3) / (threshold - q3) if threshold > q3 else 50.0
    span = threshold - median if threshold > median else threshold or 1
    return clamp(50 + 50 * (uc - threshold) / span)


def detect(project: dict, peers: list[dict], benchmark: dict | None, params: dict, bands: list,
           regional_peers: list[dict] | None = None, price_indices: list[dict] | None = None) -> DetectorOutput:
    uc = unit_cost(project)
    if uc is None:
        return unavailable(TYPE, VERSION, "Unit cost cannot be calculated: sanctioned amount or quantity is missing.",
                           caveats=["Unavailable is not zero: no risk score was produced."])
    unit = project.get("unit_of_measure")
    basis = resolve(project, benchmark, peers, regional_peers, price_indices, params)
    tier = basis["tier"]
    if tier is None:
        a = {x["tier"]: x["peer_count"] for x in basis["attempts"]}
        return unavailable(
            TYPE, VERSION, f"Only {a.get(2, 0)} comparable projects (same district, category and unit); "
            f"at least {params['min_peers']} are needed" + (f" (state/regional group: {a[3]})." if 3 in a else "."),
            peer_count=a.get(2, 0), matching_criteria=["district", "category", "unit_of_measure"],
            tiers_attempted=basis["attempts"], min_peers=params["min_peers"], caveats=basis["caveats"])
    if tier == 1:
        b = basis["benchmark"]
        rate = float(b["unit_rate"])
        ratio = uc / rate
        score = r2(clamp((ratio - 1) * 100))
        return DetectorOutput(
            TYPE, VERSION, True,
            f"Unit cost {uc:,.2f} per {unit} is {ratio:.2f}× the reference rate {rate:,.2f} ({b['source_label']}).",
            score, band_for(score, bands), "LOW" if b.get("is_synthetic") else "MEDIUM",
            {"tier": 1, "tier_label": "BENCHMARK", "unit_cost": r2(uc), "benchmark_rate": rate, "ratio": round(ratio, 4),
             "benchmark_id": b["id"], "index_ratio": None, "sample_size": None},
            [f"benchmark:{b['id']}", f"project:{project['id']}"],
            {"method": "BENCHMARK", "tier": 1, "tier_label": "BENCHMARK", "benchmark_synthetic": b.get("is_synthetic", True),
             "benchmark_match": b.get("match_level"), "benchmark_reference_code": b.get("reference_code"),
             "benchmark_source": b["source_label"], "price_index": None, "caveats": basis["caveats"]})
    st, idx = basis["stats"], basis["index"]
    q1, median, q3, threshold = st["q1"], st["median"], st["q3"], st["threshold"]
    score = r2(_peer_score(uc, median, q3, threshold))
    position = ("above the peer upper threshold" if uc > threshold
                else ("above the peer median" if uc > median else "at or below the peer median"))
    scope_txt = "regional peers" if tier == 3 else "peers"
    conf = "LOW" if tier == 3 else ("MEDIUM" if st["n"] >= params["min_peers_medium_confidence"] else "LOW")
    return DetectorOutput(
        TYPE, VERSION, True,
        f"Unit cost {uc:,.2f} per {unit} is {position} (median {median:,.2f}, threshold {threshold:,.2f}, "
        f"{st['n']} {scope_txt}).",
        score, band_for(score, bands), conf,
        {"tier": tier, "tier_label": basis["tier_label"], "unit_cost": r2(uc), "peer_q1": r2(q1), "peer_median": r2(median),
         "peer_q3": r2(q3), "peer_iqr": r2(st["iqr"]), "upper_threshold": r2(threshold), "peer_count": st["n"],
         "sample_size": st["n"], "index_ratio": idx["index_ratio"]},
        [f"project:{project['id']}"],
        {"method": "PEER_IQR" if tier == 2 else "REGIONAL_PEER_IQR", "tier": tier, "tier_label": basis["tier_label"],
         "peer_scope": basis["scope"], "iqr_k": params["iqr_k"], "sample_size": st["n"], "min_peers": params["min_peers"],
         "specification_matched": basis["spec_matched"],
         "matching_criteria": (["district"] if tier == 2 else ["state"]) + ["category", "unit_of_measure"]
         + (["specification_key"] if basis["spec_matched"] else []),
         "price_index": idx, "caveats": basis["caveats"]})
