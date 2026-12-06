"""COST_OUTLIER: unit cost vs a labelled benchmark, else vs comparable peers (median / Q3 + k*IQR)."""
from app.features.risk_analysis.detectors.common import DetectorOutput, band_for, clamp, quantiles, r2, unavailable

TYPE, VERSION = "COST_OUTLIER", "1.0.0"


def _unit_cost(p: dict):
    if p.get("sanctioned_amount") is None or not p.get("quantity"):
        return None
    return float(p["sanctioned_amount"]) / float(p["quantity"])


def _peer_score(uc, median, q3, threshold):
    if uc <= median:
        return 0.0
    if uc <= q3:
        return 25 * (uc - median) / (q3 - median) if q3 > median else 0.0
    if uc <= threshold:
        return 25 + 25 * (uc - q3) / (threshold - q3) if threshold > q3 else 50.0
    span = threshold - median if threshold > median else threshold or 1
    return clamp(50 + 50 * (uc - threshold) / span)


def detect(project: dict, peers: list[dict], benchmark: dict | None, params: dict, bands: list) -> DetectorOutput:
    uc = _unit_cost(project)
    if uc is None:
        return unavailable(TYPE, VERSION, "Unit cost cannot be calculated: sanctioned amount or quantity is missing.")
    unit = project.get("unit_of_measure")
    caveats = ["No price-index time adjustment was applied (no reliable index available)."]
    if benchmark:
        rate = float(benchmark["unit_rate"])
        ratio = uc / rate
        score = r2(clamp((ratio - 1) * 100))
        caveats.append(benchmark["source_label"])
        return DetectorOutput(
            TYPE, VERSION, True,
            f"Unit cost {uc:,.2f} per {unit} is {ratio:.2f}× the reference rate {rate:,.2f} ({benchmark['source_label']}).",
            score, band_for(score, bands), "LOW" if benchmark.get("is_synthetic") else "MEDIUM",
            {"unit_cost": r2(uc), "benchmark_rate": rate, "ratio": round(ratio, 4)},
            [f"benchmark:{benchmark['id']}", f"project:{project['id']}"],
            {"method": "BENCHMARK", "benchmark_synthetic": benchmark.get("is_synthetic", True), "caveats": caveats})
    costs = [c for c in (_unit_cost(x) for x in peers if x["id"] != project["id"]) if c is not None]
    if len(costs) < params["min_peers"]:
        return unavailable(TYPE, VERSION, f"Only {len(costs)} comparable projects (same district, category and unit); "
                           f"at least {params['min_peers']} are needed.", peer_count=len(costs),
                           matching_criteria=["district", "category", "unit_of_measure"])
    q1, median, q3 = quantiles(costs)
    threshold = q3 + params["iqr_k"] * (q3 - q1)
    score = r2(_peer_score(uc, median, q3, threshold))
    position = "above the peer upper threshold" if uc > threshold else ("above the peer median" if uc > median else "at or below the peer median")
    return DetectorOutput(
        TYPE, VERSION, True,
        f"Unit cost {uc:,.2f} per {unit} is {position} (median {median:,.2f}, threshold {threshold:,.2f}, {len(costs)} peers).",
        score, band_for(score, bands), "MEDIUM" if len(costs) >= params["min_peers_medium_confidence"] else "LOW",
        {"unit_cost": r2(uc), "peer_median": r2(median), "peer_q1": r2(q1), "peer_q3": r2(q3),
         "upper_threshold": r2(threshold), "peer_count": len(costs)},
        [f"project:{project['id']}"],
        {"method": "PEER_IQR", "iqr_k": params["iqr_k"], "matching_criteria": ["district", "category", "unit_of_measure"],
         "caveats": caveats + ["Peers match only on category and unit; specifications were not compared."]})
