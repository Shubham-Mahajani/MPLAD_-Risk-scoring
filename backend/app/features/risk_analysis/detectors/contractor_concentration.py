"""CONTRACTOR_CONCENTRATION: HHI of contractor payment value in the project's district/category cohort."""
from collections import defaultdict

from app.features.risk_analysis.detectors.common import DetectorOutput, band_for, clamp, r2, unavailable

TYPE, VERSION = "CONTRACTOR_CONCENTRATION", "1.0.0"


def _cohort_stats(cohort_payments: list[dict]):
    value, projects = defaultdict(float), defaultdict(set)
    for p in cohort_payments:
        if p.get("contractor_id"):
            value[p["contractor_id"]] += float(p["amount"])
            projects[p["contractor_id"]].add(p["project_id"])
    return value, projects


def detect(project: dict, own_payments: list[dict], cohort_payments_by_level: dict, cohort_sizes: dict,
           params: dict, bands: list) -> DetectorOutput:
    linked = [p for p in own_payments if p.get("contractor_id")]
    if not linked:
        return unavailable(TYPE, VERSION, "No payments for this project are linked to a contractor.")
    level = "district_category" if cohort_sizes["district_category"] >= params["min_cohort_projects"] else "district"
    if cohort_sizes[level] < params["min_cohort_projects"]:
        return unavailable(TYPE, VERSION, f"Cohort has {cohort_sizes[level]} projects; at least "
                           f"{params['min_cohort_projects']} are needed.", cohort_level=level)
    value, projects = _cohort_stats(cohort_payments_by_level[level])
    total = sum(value.values())
    if total <= 0 or len(value) == 0:
        return unavailable(TYPE, VERSION, "Cohort has no contractor-linked payment value.")
    own_value = defaultdict(float)
    for p in linked:
        own_value[p["contractor_id"]] += float(p["amount"])
    main = max(own_value, key=lambda k: (own_value[k], k))
    shares = {k: v / total for k, v in value.items()}
    hhi = sum(s * s for s in shares.values())
    n = len(shares)
    hhi_norm = (hhi - 1 / n) / (1 - 1 / n) if n > 1 else 1.0
    top = max(shares.values())
    score = r2(clamp(100 * hhi_norm * (shares[main] / top)))
    project_share = len(projects[main]) / cohort_sizes[level]
    reason = (f"Contractor {main_label(linked, main)} holds {shares[main]:.0%} of contractor-linked payment value and "
              f"{project_share:.0%} of projects in the {level.replace('_', ' + ')} cohort (HHI {hhi:.2f}, {n} contractors). "
              "Concentration can reflect legitimate market structure.")
    return DetectorOutput(
        TYPE, VERSION, True, reason, score, band_for(score, bands), "MEDIUM" if level == "district_category" else "LOW",
        {"hhi": round(hhi, 4), "hhi_normalised": round(hhi_norm, 4), "contractor_value_share": round(shares[main], 4),
         "contractor_project_share": round(project_share, 4), "contractors_in_cohort": n, "cohort_projects": cohort_sizes[level]},
        [f"contractor:{main}"] + [f"payment:{p['id']}" for p in linked if p["contractor_id"] == main],
        {"cohort_level": level, "min_cohort_projects": params["min_cohort_projects"], "period": "all recorded payments",
         "caveats": ["Not proof of collusion; compare with prior periods before drawing conclusions."]})


def main_label(payments: list[dict], contractor_id: str) -> str:
    for p in payments:
        if p["contractor_id"] == contractor_id and p.get("contractor_source_id"):
            return p["contractor_source_id"]
    return contractor_id
