"""Pure benchmark / peer-cost engine for COST_OUTLIER. No database access: plain dicts in, plain dicts out.

Hierarchy (RISK_ENGINE.md):
  tier 1  matched BenchmarkReference (district+spec > district > spec > category/unit)
  tier 2  same-district historical peers (category + unit, spec-matched when enough), >= min_peers
  tier 3  state / regional peers with an explicit caveat and LOW confidence, >= min_peers
  then    price-index time adjustment of historical peer cost:
          adjusted = historical_cost * (current_index / historical_index), only when both index values exist.
Unavailable is never zero: when no tier qualifies, `resolve` returns tier None.
"""
from datetime import date
from statistics import median as _median

NO_INDEX_CAVEAT = "No price-index time adjustment was applied"
TIER_LABELS = {1: "BENCHMARK", 2: "DISTRICT_PEERS", 3: "REGIONAL_PEERS"}


def unit_cost(p: dict):
    if p.get("sanctioned_amount") is None or not p.get("quantity"):
        return None
    return float(p["sanctioned_amount"]) / float(p["quantity"])


def spec_key(p: dict) -> str | None:
    s = p.get("specifications")
    v = s.get("specification_key") if isinstance(s, dict) else None
    return str(v).strip().lower() if v not in (None, "") else None


def _cat_unit(p: dict) -> tuple[str, str]:
    return (p.get("category") or "").strip().lower(), (p.get("unit_of_measure") or "").strip().lower()


def quantiles(values: list[float]) -> tuple[float, float, float]:
    """Q1, median, Q3 by linear interpolation (inclusive method; deterministic)."""
    xs = sorted(values)

    def q(p):
        pos = (len(xs) - 1) * p
        lo, hi = int(pos), min(int(pos) + 1, len(xs) - 1)
        return xs[lo] + (xs[hi] - xs[lo]) * (pos - lo)
    return q(0.25), q(0.5), q(0.75)


def peer_stats(costs: list[float], k: float) -> dict:
    q1, med, q3 = quantiles(costs)
    iqr = q3 - q1
    return {"q1": q1, "median": med, "q3": q3, "iqr": iqr, "threshold": q3 + k * iqr, "n": len(costs)}


# ---- tier 1 -----------------------------------------------------------------------------------------------------
def match_benchmark(refs: list[dict], project: dict) -> dict | None:
    """Most specific applicable reference. Ranking: district+spec, district, spec-only, general; then latest valid_from.
    Each ref: id, category, unit_of_measure, district_id, specification_key, reference_code, unit_rate, valid_from,
    valid_to, source_label, is_synthetic."""
    cat, unit = _cat_unit(project)
    if not cat or not unit:
        return None
    pspec, start = spec_key(project), project.get("start_date")
    best, best_rank = None, None
    for r in refs:
        if (r["category"] or "").strip().lower() != cat or (r["unit_of_measure"] or "").strip().lower() != unit:
            continue
        d_match = r.get("district_id") is not None
        if d_match and r["district_id"] != project.get("district_id"):
            continue
        rspec = (r.get("specification_key") or "").strip().lower() or None
        if rspec is not None and rspec != pspec:
            continue
        if start is not None and (start < r["valid_from"] or (r.get("valid_to") and start > r["valid_to"])):
            continue
        rank = (d_match and rspec is not None, d_match, rspec is not None, r["valid_from"], r["id"])
        if best_rank is None or rank > best_rank:
            best, best_rank = r, rank
    if best is None:
        return None
    level = {(True, True): "DISTRICT_SPECIFICATION", (True, False): "DISTRICT", (False, True): "SPECIFICATION",
             (False, False): "CATEGORY_UNIT"}[(best.get("district_id") is not None,
                                              bool((best.get("specification_key") or "").strip()))]
    return {"id": best["id"], "unit_rate": best["unit_rate"], "source_label": best["source_label"],
            "is_synthetic": best.get("is_synthetic", True), "match_level": level,
            "reference_code": best.get("reference_code")}


# ---- price index ------------------------------------------------------------------------------------------------
def period_of(d: date) -> tuple[int, int]:
    return d.year, (d.month - 1) // 3 + 1


def _lookup(series: dict, d: date):
    y, q = period_of(d)
    if (y, q) in series:
        return series[(y, q)], f"{y}-Q{q}"
    if (y, 0) in series:
        return series[(y, 0)], f"{y}-annual"
    return None, None


def build_series(indices: list[dict], category: str | None) -> list[tuple[str, str, dict]]:
    """Candidate series for a category: category-specific first, then all-category (''), deterministic order."""
    cat = (category or "").strip().lower()
    grouped: dict[tuple[str, str], dict] = {}
    for r in indices:
        c = (r.get("category") or "").strip().lower()
        if c in ("", cat):
            grouped.setdefault((r["index_name"], c), {})[(int(r["period_year"]), int(r["period_quarter"]))] = float(r["index_value"])
    return [(n, c, s) for (n, c), s in sorted(grouped.items(), key=lambda kv: (kv[0][1] == "", kv[0][0]))]


def adjust_peers(peers: list[dict], project: dict, indices: list[dict]) -> tuple[list[float], dict]:
    """Return (peer unit costs, optionally index-adjusted) and an index-adjustment disclosure dict."""
    costs_raw = [(unit_cost(x), x.get("start_date")) for x in peers if unit_cost(x) is not None]
    raw = [c for c, _ in costs_raw]
    none = {"applied": False, "index_name": None, "index_category": None, "target_period": None, "target_index_value": None,
            "peers_adjusted": 0, "peers_total": len(raw), "index_ratio": None, "ratio_min": None, "ratio_max": None}
    target_date = project.get("start_date")
    if not indices or target_date is None:
        return raw, {**none, "reason": "no price-index values or project start date available"}
    for name, cat, series in build_series(indices, project.get("category")):
        target, tlabel = _lookup(series, target_date)
        if target is None:
            continue
        out, ratios = [], []
        for c, d in costs_raw:
            hist = _lookup(series, d)[0] if d is not None else None
            if hist:
                ratio = target / hist
                ratios.append(ratio)
                out.append(c * ratio)
            else:
                out.append(c)
        if not ratios:
            continue
        return out, {"applied": True, "index_name": name, "index_category": cat, "target_period": tlabel,
                     "target_index_value": target, "peers_adjusted": len(ratios), "peers_total": len(raw),
                     "index_ratio": round(float(_median(ratios)), 6), "ratio_min": round(min(ratios), 6),
                     "ratio_max": round(max(ratios), 6)}
    return raw, {**none, "reason": "no price index covers both the project period and the peer periods"}


# ---- resolution -------------------------------------------------------------------------------------------------
def _peer_pool(project: dict, pool: list[dict]) -> list[dict]:
    key = _cat_unit(project)
    return [x for x in pool if x["id"] != project["id"] and _cat_unit(x) == key and unit_cost(x) is not None]


def resolve(project: dict, benchmark: dict | None, district_peers: list[dict], regional_peers: list[dict] | None,
            indices: list[dict] | None, params: dict) -> dict:
    """Pick the best available basis. Returns {"tier": 1|2|3|None, ...}. Never raises on missing data."""
    if benchmark:
        caveats = [NO_INDEX_CAVEAT + " (benchmark rate is taken as in force for the project period).",
                   benchmark["source_label"]]
        if benchmark.get("is_synthetic"):
            caveats.append("Benchmark is synthetic demo data, not an official Schedule of Rates.")
        return {"tier": 1, "tier_label": TIER_LABELS[1], "benchmark": benchmark, "index": None, "caveats": caveats}
    min_peers, k = params["min_peers"], params["iqr_k"]
    attempts = []
    pspec = spec_key(project)
    local = _peer_pool(project, district_peers)
    spec_peers = [x for x in local if spec_key(x) == pspec] if pspec else []
    spec_matched = len(spec_peers) >= min_peers
    chosen = spec_peers if spec_matched else local
    attempts.append({"tier": 2, "scope": "DISTRICT", "peer_count": len(chosen), "required": min_peers})
    scopes = [(2, "DISTRICT", chosen, spec_matched)]
    if regional_peers is not None:
        regional = _peer_pool(project, regional_peers)
        attempts.append({"tier": 3, "scope": "STATE", "peer_count": len(regional), "required": min_peers})
        scopes.append((3, "STATE", regional, False))
    for tier, scope, pool, spec_ok in scopes:
        if len(pool) < min_peers:
            continue
        costs, idx = adjust_peers(pool, project, indices or [])
        if idx["applied"]:
            caveats = [f"Peer costs were index-adjusted using {idx['index_name']} to {idx['target_period']} "
                       f"({idx['peers_adjusted']} of {idx['peers_total']} peers had index values)."]
            if idx["peers_adjusted"] < idx["peers_total"]:
                caveats.append(f"{idx['peers_total'] - idx['peers_adjusted']} peer(s) lacked an index value and were "
                               "left unadjusted.")
        else:
            caveats = [f"{NO_INDEX_CAVEAT} ({idx.get('reason', 'no reliable index available')})."]
        caveats.append("Peers were matched on specification key." if spec_ok else
                       "Peers match only on category and unit; specifications were not compared.")
        if tier == 3:
            caveats.append("Too few comparable projects exist in the district; this uses a state/regional peer group "
                           "from the wider state (including this district), so regional price differences may distort the comparison. "
                           "Confidence is LOW.")
        return {"tier": tier, "tier_label": TIER_LABELS[tier], "scope": scope, "stats": peer_stats(costs, k),
                "index": idx, "spec_matched": spec_ok, "caveats": caveats, "attempts": attempts}
    return {"tier": None, "tier_label": None, "attempts": attempts,
            "caveats": [NO_INDEX_CAVEAT + " (no comparison basis was available)."]}
