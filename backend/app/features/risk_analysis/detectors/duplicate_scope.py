"""DUPLICATE_SCOPE: potential overlap from text (TF-IDF cosine), distance, scope and date overlap."""
import math
import re
from collections import Counter

from app.features.risk_analysis.detectors.common import DetectorOutput, band_for, r2, unavailable

TYPE, VERSION = "DUPLICATE_SCOPE", "1.0.0"
STOP = {"the", "a", "an", "of", "and", "for", "in", "at", "to", "with", "on", "by", "synthetic", "ward", "district"}


def tokens(text: str) -> list[str]:
    return [t for t in re.findall(r"[a-z0-9]+", (text or "").lower()) if t not in STOP and len(t) > 1]


def tfidf_vectors(docs: dict[str, str]) -> dict[str, dict]:
    toks = {k: Counter(tokens(v)) for k, v in docs.items()}
    n = len(toks)
    df = Counter(t for c in toks.values() for t in c)
    vecs = {}
    for k, c in toks.items():
        v = {t: (tf / max(1, sum(c.values()))) * (math.log((1 + n) / (1 + df[t])) + 1) for t, tf in c.items()}
        norm = math.sqrt(sum(x * x for x in v.values())) or 1.0
        vecs[k] = {t: x / norm for t, x in v.items()}
    return vecs


def cosine(a: dict, b: dict) -> float:
    return sum(x * b.get(t, 0.0) for t, x in a.items())


def haversine_km(a, b) -> float:
    lat1, lon1, lat2, lon2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 6371.0 * 2 * math.asin(math.sqrt(h))


def _coords(p):
    if p.get("latitude") is None or p.get("longitude") is None:
        return None
    return float(p["latitude"]), float(p["longitude"])


def _components(p, c, vecs, params):
    comp = {"text": cosine(vecs[p["id"]], vecs[c["id"]])}
    a, b = _coords(p), _coords(c)
    if a and b:
        d = haversine_km(a, b)
        comp["geo"] = max(0.0, 1 - d / params["radius_km"])
        comp["distance_km"] = round(d, 3)
    same_cat = 1.0 if (p.get("category") or "").lower() == (c.get("category") or "").lower() and p.get("category") else 0.0
    q1, q2 = p.get("quantity"), c.get("quantity")
    same_unit = (p.get("unit_of_measure") or "").lower() == (c.get("unit_of_measure") or "").lower()
    qsim = 1 - abs(float(q1) - float(q2)) / max(float(q1), float(q2)) if q1 and q2 and same_unit else 0.0
    comp["scope"] = 0.5 * same_cat + 0.5 * qsim
    if p.get("start_date") and p.get("expected_end_date") and c.get("start_date") and c.get("expected_end_date"):
        comp["time"] = 1.0 if p["start_date"] <= c["expected_end_date"] and c["start_date"] <= p["expected_end_date"] else 0.0
    return comp


def detect(project: dict, candidates: list[dict], params: dict, bands: list) -> DetectorOutput:
    others = [c for c in candidates if c["id"] != project["id"]]
    if not tokens(f"{project.get('title')} {project.get('description')}"):
        return unavailable(TYPE, VERSION, "Project title and description are empty; scope cannot be compared.")
    if not others:
        return unavailable(TYPE, VERSION, "No other projects in the same district to compare against.")
    vecs = tfidf_vectors({x["id"]: f"{x.get('title')} {x.get('description')}" for x in others + [project]})
    w = params["duplicate_weights"]
    best = None
    for c in others:
        comp = _components(project, c, vecs, params)
        avail = [k for k in ("text", "geo", "scope", "time") if k in comp]
        score = sum(w[k] * comp[k] for k in avail) / sum(w[k] for k in avail)
        key = (round(score, 6), c["source_project_id"])
        if best is None or key > best[0]:
            best = (key, c, comp, avail)
    (cand_score, _), match, comp, avail = best
    score = r2(cand_score * 100)
    far = comp.get("distance_km") is not None and comp["distance_km"] > params["radius_km"] * params["far_multiplier"]
    if far:
        score = min(score, params["far_score_cap"])
    detail = ", ".join(f"{k} {comp[k]:.2f}" for k in avail)
    dist = f", {comp['distance_km']:.2f} km apart" if "distance_km" in comp else ", distance unknown"
    reason = (f"Closest match is {match['source_project_id']} ({detail}{dist}). "
              + ("Similar description but far apart; overlap unlikely without a shared asset." if far else
                 "Potential overlap requiring verification." if score >= bands[1]["min"] else "No material overlap indicated."))
    missing = [k for k in ("geo", "time") if k not in avail]
    return DetectorOutput(
        TYPE, VERSION, True, reason, score, band_for(score, bands), "LOW" if missing else "MEDIUM",
        {"candidate_score": round(cand_score, 4), "matched_project_id": match["id"],
         "matched_source_project_id": match["source_project_id"],
         **{f"{k}_score": round(comp[k], 4) for k in avail}, "distance_km": comp.get("distance_km")},
        [f"project:{match['id']}"],
        {"weights": w, "components_used": avail, "components_missing": missing, "radius_km": params["radius_km"],
         "candidates_compared": len(others), "cohort": "same district", "far_apart_capped": far,
         "caveats": ["Similarity is a prompt for verification, never a finding of duplication."]})
