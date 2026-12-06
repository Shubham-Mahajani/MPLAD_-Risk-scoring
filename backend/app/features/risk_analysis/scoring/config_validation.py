"""Pure validation of scoring-config payloads (no DB). Returns a list of {field, message} problems."""
DETECTORS = ("COST_OUTLIER", "PAYMENT_PROGRESS_GAP", "DUPLICATE_SCOPE", "CONTRACTOR_CONCENTRATION")
SCORED_BANDS = ("LOW", "MEDIUM", "HIGH", "CRITICAL")
_TOL = 1e-6


def validate_weights(weights: dict) -> list[dict]:
    """All four detectors, non-negative; total must be 1 (fractions, per contract) or 100 (percent, as seeded)."""
    errs = []
    if set(weights) != set(DETECTORS):
        errs.append({"field": "weights", "message": f"weights must have exactly these keys: {', '.join(DETECTORS)}."})
        return errs
    if any(not isinstance(v, (int, float)) or isinstance(v, bool) or v < 0 for v in weights.values()):
        errs.append({"field": "weights", "message": "weights must be non-negative numbers."})
        return errs
    total = sum(weights.values())
    if abs(total - 1) > _TOL and abs(total - 100) > _TOL:
        errs.append({"field": "weights", "message": f"weights must sum to 1 (or 100 if given as percentages); got {total:g}."})
    return errs


def validate_min_coverage(v) -> list[dict]:
    if not isinstance(v, (int, float)) or isinstance(v, bool) or not 0 <= v <= 1:
        return [{"field": "min_coverage", "message": "min_coverage must be between 0 and 1."}]
    return []


def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and v == v and abs(v) != float("inf")


def validate_bands(bands: list) -> list[dict]:
    """Exactly LOW, MEDIUM, HIGH, CRITICAL once each, ascending, from 0 to 100, no overlap and no gap > 0.01."""
    errs = []
    for i, b in enumerate(bands):
        if not (isinstance(b, dict) and b.get("band") in SCORED_BANDS and _num(b.get("min")) and _num(b.get("max"))
                and 0 <= b["min"] <= b["max"] <= 100):
            errs.append({"field": f"bands[{i}]", "message": "each band needs band (LOW|MEDIUM|HIGH|CRITICAL) and 0 <= min <= max <= 100."})
    if errs:
        return errs
    if [b["band"] for b in bands] != list(SCORED_BANDS):
        return [{"field": "bands", "message": "bands must be exactly LOW, MEDIUM, HIGH, CRITICAL, once each, in ascending order."}]
    if bands[0]["min"] != 0 or bands[-1]["max"] != 100:
        errs.append({"field": "bands", "message": "bands must start at 0 and end at 100."})
    for prev, nxt in zip(bands, bands[1:]):
        gap = nxt["min"] - prev["max"]
        if gap <= 0 or gap > 0.01 + 1e-9:
            errs.append({"field": "bands", "message": f"{prev['band']} and {nxt['band']} must be contiguous without overlap "
                         "(next min - previous max in (0, 0.01])."})
    return errs


POSITIVE = ("iqr_k", "radius_km", "far_multiplier", "far_score_cap", "gap_full_score")
NON_NEGATIVE = ("gap_tolerance", "stale_progress_days")
INTEGERS = ("min_peers", "min_peers_medium_confidence", "min_cohort_projects")
DUP_KEYS = ("text", "geo", "scope", "time")


def validate_parameters(params: dict) -> list[dict]:
    errs = []

    def bad(k, msg):
        errs.append({"field": f"parameters.{k}", "message": msg})
    for k in POSITIVE:
        if k in params and not (_num(params[k]) and params[k] > 0):
            bad(k, f"{k} must be a positive number.")
    for k in NON_NEGATIVE:
        if k in params and not (_num(params[k]) and params[k] >= 0):
            bad(k, f"{k} must be a non-negative number.")
    for k in INTEGERS:
        if k in params and not (isinstance(params[k], int) and not isinstance(params[k], bool) and params[k] >= 1):
            bad(k, f"{k} must be an integer >= 1.")
    if "duplicate_weights" in params:
        dw = params["duplicate_weights"]
        if not (isinstance(dw, dict) and set(dw) == set(DUP_KEYS) and all(_num(v) and v >= 0 for v in dw.values())):
            bad("duplicate_weights", f"duplicate_weights must be an object of non-negative numbers with keys {', '.join(DUP_KEYS)}.")
    return errs


def validate_config(weights: dict, min_coverage, bands: list, parameters: dict) -> list[dict]:
    return (validate_weights(weights) + validate_min_coverage(min_coverage) + validate_bands(bands)
            + validate_parameters(parameters))
