"""PAYMENT_PROGRESS_GAP: cumulative payments / sanctioned amount vs latest (verified) physical progress."""
from datetime import date

from app.features.risk_analysis.detectors.common import DetectorOutput, band_for, clamp, r2, unavailable

TYPE, VERSION = "PAYMENT_PROGRESS_GAP", "1.0.0"


def detect(project: dict, payments: list[dict], progress: list[dict], params: dict, bands: list) -> DetectorOutput:
    sanctioned = project.get("sanctioned_amount")
    if not sanctioned:
        return unavailable(TYPE, VERSION, "Sanctioned amount is missing, so a payment ratio cannot be calculated.")
    if not progress:
        return unavailable(TYPE, VERSION, "No physical progress has been reported; this is not treated as 0% progress.")
    verified = [p for p in progress if (p.get("verification_status") or "").upper() == "VERIFIED"]
    latest = max(verified or progress, key=lambda p: (p["progress_date"], p["id"]))
    paid = sum(float(p["amount"]) for p in payments)
    payment_ratio = paid / float(sanctioned)
    progress_ratio = float(latest["reported_physical_progress"]) / 100
    gap = payment_ratio - progress_ratio
    caveats, confidence = [], "MEDIUM"
    if not verified:
        confidence = "LOW"
        caveats.append("Only unverified progress is available.")
    last_payment: date | None = max((p["payment_date"] for p in payments), default=None)
    if last_payment and (last_payment - latest["progress_date"]).days > params["stale_progress_days"]:
        confidence = "LOW"
        caveats.append(f"Progress report predates the latest payment by more than {params['stale_progress_days']} days.")
    if not payments:
        caveats.append("No payments are recorded for this project.")
    caveats.append("Staged payments, mobilisation advances, retention and reporting lag can legitimately explain a gap.")
    tol, full = params["gap_tolerance"], params["gap_full_score"]
    score = r2(clamp((gap - tol) / (full - tol) * 100))
    if gap > tol:
        reason = (f"Recorded payments ({payment_ratio:.0%} of sanctioned) are ahead of reported physical progress "
                  f"({progress_ratio:.0%}) by {gap * 100:.0f} percentage points.")
    else:
        reason = (f"Recorded payments ({payment_ratio:.0%}) are not materially ahead of reported progress "
                  f"({progress_ratio:.0%}).")
    return DetectorOutput(
        TYPE, VERSION, True, reason, score, band_for(score, bands), confidence,
        {"payment_ratio": round(payment_ratio, 4), "physical_progress_ratio": round(progress_ratio, 4),
         "gap": round(gap, 4), "cumulative_payments": r2(paid)},
        [f"payment:{p['id']}" for p in payments] + [f"progress:{latest['id']}"],
        {"progress_used": "VERIFIED" if verified else "UNVERIFIED", "progress_date": latest["progress_date"].isoformat(),
         "gap_tolerance": tol, "gap_full_score": full, "caveats": caveats})
