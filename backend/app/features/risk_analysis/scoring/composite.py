"""Composite score and coverage over available detectors (RISK_ENGINE.md)."""
from app.features.risk_analysis.detectors.common import band_for, r2

COMPLETENESS_FIELDS = ["sanctioned_amount", "quantity", "unit_of_measure", "estimated_amount", "latitude", "start_date",
                       "expected_end_date", "description"]


def composite(outputs: list, weights: dict, bands: list, min_coverage: float) -> dict:
    total = sum(weights.values())
    avail = [o for o in outputs if o.available]
    avail_w = sum(weights[o.detector_type] for o in avail)
    coverage = avail_w / total if total else 0.0
    score = r2(sum(weights[o.detector_type] * o.normalised_score for o in avail) / avail_w) if avail_w else None
    insufficient = coverage < min_coverage or score is None
    return {"overall_risk_score": score, "coverage_score": round(coverage, 4),
            "risk_band": "NOT_ASSESSED" if insufficient else band_for(score, bands),
            "status": "INSUFFICIENT_DATA" if insufficient else "COMPLETED"}


def completeness(project: dict, payments: list, progress: list, documents: int) -> dict:
    checks = {f: project.get(f) not in (None, "") for f in COMPLETENESS_FIELDS}
    checks["payments_recorded"] = bool(payments)
    checks["contractor_linked_payments"] = any(p.get("contractor_id") for p in payments)
    checks["progress_reported"] = any((p.get("verification_status") or "").upper() != "REJECTED" for p in progress)
    checks["verified_progress"] = any((p.get("verification_status") or "").upper() == "VERIFIED" for p in progress)
    checks["documents_referenced"] = documents > 0
    present = sum(checks.values())
    return {"score": round(present / len(checks), 4), "missing": sorted(k for k, v in checks.items() if not v),
            "checks": checks}
