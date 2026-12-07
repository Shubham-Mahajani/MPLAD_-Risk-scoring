"""PAYMENT_PROGRESS_GAP: cumulative payments / sanctioned amount vs latest (verified) physical progress."""
from datetime import date

from app.features.risk_analysis.detectors.common import DetectorOutput, band_for, clamp, r2, unavailable

TYPE, VERSION = "PAYMENT_PROGRESS_GAP", "1.1.0"


def _status(p: dict) -> str:
    return (p.get("verification_status") or "").upper()


def detect(project: dict, payments: list[dict], progress: list[dict], params: dict, bands: list) -> DetectorOutput:
    sanctioned = project.get("sanctioned_amount")
    if not sanctioned:
        return unavailable(TYPE, VERSION, "Sanctioned amount is missing, so a payment ratio cannot be calculated.")
    if not progress:
        return unavailable(TYPE, VERSION, "No physical progress has been reported; this is not treated as 0% progress.")
    # Only a District Authority's VERIFIED decision counts as verified; REJECTED updates are ignored entirely.
    rejected_n = sum(1 for p in progress if _status(p) == "REJECTED")
    usable = [p for p in progress if _status(p) != "REJECTED"]
    if not usable:
        return unavailable(TYPE, VERSION, "Every reported progress update was rejected on review; there is no "
                           "usable physical progress. This is not treated as 0% progress.")
    verified = [p for p in usable if _status(p) == "VERIFIED"]
    latest = max(verified or usable, key=lambda p: (p["progress_date"], p["id"]))
    value = latest["reported_physical_progress"]
    if verified and latest.get("verified_physical_progress") is not None:
        value = latest["verified_physical_progress"]
    paid = sum(float(p["amount"]) for p in payments)
    payment_ratio = paid / float(sanctioned)
    progress_ratio = float(value) / 100
    gap = payment_ratio - progress_ratio
    caveats, confidence = [], "MEDIUM"
    if not verified:
        confidence = "LOW"
        caveats.append("Only unverified progress is available.")
    elif float(value) != float(latest["reported_physical_progress"]):
        caveats.append("The verified progress figure was corrected by a District Authority; the agency reported "
                       f"{float(latest['reported_physical_progress']):.0f}%.")
    if rejected_n:
        caveats.append(f"{rejected_n} rejected progress update(s) were ignored.")
    last_payment: date | None = max((p["payment_date"] for p in payments), default=None)
    if last_payment and (last_payment - latest["progress_date"]).days > params["stale_progress_days"]:
        confidence = "LOW"
        caveats.append(f"Progress report predates the latest payment by more than {params['stale_progress_days']} days.")
    if not payments:
        caveats.append("No payments are recorded for this project.")
    caveats.append("Staged payments, mobilisation advances, retention and reporting lag can legitimately explain a gap.")
    tol, full = params["gap_tolerance"], params["gap_full_score"]
    score = r2(clamp((gap - tol) / (full - tol) * 100))
    kind = "verified" if verified else "reported (unverified)"
    if gap > tol:
        reason = (f"Recorded payments ({payment_ratio:.0%} of sanctioned) are ahead of {kind} physical progress "
                  f"({progress_ratio:.0%}) by {gap * 100:.0f} percentage points.")
    else:
        reason = (f"Recorded payments ({payment_ratio:.0%}) are not materially ahead of {kind} progress "
                  f"({progress_ratio:.0%}).")
    return DetectorOutput(
        TYPE, VERSION, True, reason, score, band_for(score, bands), confidence,
        {"payment_ratio": round(payment_ratio, 4), "physical_progress_ratio": round(progress_ratio, 4),
         "gap": round(gap, 4), "cumulative_payments": r2(paid)},
        [f"payment:{p['id']}" for p in payments] + [f"progress:{latest['id']}"],
        {"progress_used": "VERIFIED" if verified else "UNVERIFIED",
         "progress_value_pct": round(float(value), 2), "rejected_updates_ignored": rejected_n,
         "reported_value_pct": round(float(latest["reported_physical_progress"]), 2), "progress_date": latest["progress_date"].isoformat(),
         "gap_tolerance": tol, "gap_full_score": full, "caveats": caveats})
