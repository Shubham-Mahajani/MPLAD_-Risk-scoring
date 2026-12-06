// SYNTHETIC risk fixtures. Detector payloads mirror backend/app/features/risk_analysis/detectors/*.py and
// benchmark_engine/engine.py (raw_metric + calculation_metadata). Scores are review-priority signals only.
import { CONTRACTORS } from "./projects";
import { EXTRA_RECIPES } from "./world";

export const WEIGHTS = { COST_OUTLIER: 35, PAYMENT_PROGRESS_GAP: 30, DUPLICATE_SCOPE: 20, CONTRACTOR_CONCENTRATION: 15 };
export const BANDS = [
  { band: "LOW", min: 0, max: 24.99 }, { band: "MEDIUM", min: 25, max: 49.99 },
  { band: "HIGH", min: 50, max: 74.99 }, { band: "CRITICAL", min: 75, max: 100 },
];
export const PARAMETERS = {
  iqr_k: 1.5, min_peers: 5, min_peers_medium_confidence: 10, gap_tolerance: 0.1, gap_full_score: 0.5, stale_progress_days: 180,
  radius_km: 2.0, duplicate_weights: { text: 0.4, geo: 0.3, scope: 0.2, time: 0.1 }, min_cohort_projects: 5, far_multiplier: 5, far_score_cap: 20.0,
};
const MIN_COVERAGE = 0.5;
const NOTES = "demo-v2: adds far-apart cap for duplicate scope. Demo defaults. Not statistically calibrated policy; bands are not official thresholds.";
export const SYNTHETIC_LABEL = "SYNTHETIC DEMO BENCHMARK - not an official Schedule of Rates";

export const CONFIGS = [
  { id: "cfg-2", version: "demo-v2", weights: WEIGHTS, parameters: PARAMETERS, bands: BANDS, min_coverage: MIN_COVERAGE, is_active: true, notes: NOTES, created_by: "usr-adm", created_at: "2026-10-01T09:00:00Z" },
  { id: "cfg-1", version: "demo-v1", weights: { COST_OUTLIER: 40, PAYMENT_PROGRESS_GAP: 30, DUPLICATE_SCOPE: 15, CONTRACTOR_CONCENTRATION: 15 }, parameters: { ...PARAMETERS, far_score_cap: 100 },
    bands: BANDS, min_coverage: 0.4, is_active: false, notes: "demo-v1: first demo defaults (superseded).", created_by: "usr-adm", created_at: "2026-08-15T09:00:00Z" },
];

export const BENCHMARKS = [
  { id: "bm-roads", category: "Roads", unit_of_measure: "km", district_id: null, specification_key: null, reference_code: "SYN-BM-ROAD-01", unit_rate: "2400000.00", valid_from: "2026-01-01", valid_to: null, source_label: SYNTHETIC_LABEL, is_synthetic: true, created_at: "2026-10-01T09:00:00Z" },
  { id: "bm-energy", category: "Energy", unit_of_measure: "nos", district_id: null, specification_key: null, reference_code: "SYN-BM-ENRG-01", unit_rate: "32000.00", valid_from: "2026-01-01", valid_to: null, source_label: SYNTHETIC_LABEL, is_synthetic: true, created_at: "2026-10-01T09:00:00Z" },
  { id: "bm-water", category: "Drinking Water", unit_of_measure: "nos", district_id: "jur-d-panchgangapur", specification_key: "handpump-60m", reference_code: "SYN-BM-WATR-07", unit_rate: "100000.00", valid_from: "2026-04-01", valid_to: "2027-03-31", source_label: SYNTHETIC_LABEL, is_synthetic: true, created_at: "2026-10-02T09:00:00Z" },
];
export const PRICE_INDICES = [2025, 2026].flatMap((y, yi) => [1, 2, 3, 4].map((q) => ({
  id: `pi-${y}-${q}`, index_name: "SYN-CONSTRUCTION-INDEX", category: "Roads", period_year: y, period_quarter: q,
  index_value: (100 + (yi * 4 + q - 1) * 1.7).toFixed(4), source_label: "SYNTHETIC DEMO INDEX - not an official price index", is_synthetic: true, created_at: "2026-10-01T09:00:00Z",
})));

const r2 = (v) => Math.round(v * 100) / 100;
const clamp = (v) => Math.max(0, Math.min(100, v));
const bandFor = (s) => (s == null ? "NOT_ASSESSED" : (BANDS.find((b) => s >= b.min && s <= b.max) || BANDS[3]).band);
const inr = (v) => Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const D = (detector_type, version, available, reason, score, confidence, raw_metric, evidence_refs, calculation_metadata) => ({
  detector_type, detector_version: version, available, reason, normalised_score: score, severity: bandFor(score), confidence,
  raw_metric, evidence_refs, calculation_metadata,
});
const unavailable = (type, version, reason, meta = {}) => D(type, version, false, reason, null, "NONE", {}, [], { ...meta, caveats: meta.caveats || ["Unavailable is not zero: no risk score was produced."] });

function peerScore(uc, median, q3, thr) {
  if (uc <= median) return 0;
  if (uc <= q3) return q3 > median ? (25 * (uc - median)) / (q3 - median) : 0;
  if (uc <= thr) return thr > q3 ? 25 + (25 * (uc - q3)) / (thr - q3) : 50;
  const span = thr > median ? thr - median : thr || 1;
  return clamp(50 + (50 * (uc - thr)) / span);
}

// ---- detector builders --------------------------------------------------------------------------------------
function cost(p, spec) {
  const T = "COST_OUTLIER", V = "1.1.0";
  const uc = p.quantity && p.sanctioned_amount ? Number(p.sanctioned_amount) / Number(p.quantity) : null;
  if (uc == null) return unavailable(T, V, "Unit cost cannot be calculated: sanctioned amount or quantity is missing.");
  const unit = p.unit_of_measure;
  if (spec.t === 1) {
    const rate = Number(spec.rate), ratio = uc / rate, score = r2(clamp((ratio - 1) * 100));
    return D(T, V, true, `Unit cost ${inr(uc)} per ${unit} is ${ratio.toFixed(2)}x the reference rate ${inr(rate)} (${SYNTHETIC_LABEL}).`, score, "LOW",
      { tier: 1, tier_label: "BENCHMARK", unit_cost: r2(uc), benchmark_rate: rate, ratio: Number(ratio.toFixed(4)), benchmark_id: spec.id, index_ratio: null, sample_size: null },
      [`benchmark:${spec.id}`, `project:${p.id}`],
      { method: "BENCHMARK", tier: 1, tier_label: "BENCHMARK", benchmark_synthetic: true, benchmark_match: "CATEGORY_UNIT", benchmark_reference_code: spec.code, benchmark_source: SYNTHETIC_LABEL, price_index: null,
        caveats: ["Reference rate is a synthetic demo benchmark, not an official Schedule of Rates."] });
  }
  const { median, q3, n, tier } = spec;
  const q1 = median * 0.9, iqr = q3 - q1, thr = q3 + 1.5 * iqr;
  const score = r2(peerScore(uc, median, q3, thr));
  const pos = uc > thr ? "above the peer upper threshold" : uc > median ? "above the peer median" : "at or below the peer median";
  const idx = spec.index ? { applied: true, index_name: "SYN-CONSTRUCTION-INDEX", index_category: p.category, target_period: "2026-Q3", target_index_value: 110.2, peers_adjusted: n - 1, peers_total: n, index_ratio: 1.0412, ratio_min: 0.9987, ratio_max: 1.0873 }
    : { applied: false, index_name: null, index_category: null, target_period: null, target_index_value: null, peers_adjusted: 0, peers_total: n, index_ratio: null, ratio_min: null, ratio_max: null, reason: "no price-index values or project start date available" };
  return D(T, V, true, `Unit cost ${inr(uc)} per ${unit} is ${pos} (median ${inr(median)}, threshold ${inr(thr)}, ${n} ${tier === 3 ? "regional peers" : "peers"}).`, score,
    tier === 3 ? "LOW" : n >= 10 ? "MEDIUM" : "LOW",
    { tier, tier_label: tier === 3 ? "REGIONAL_PEERS" : "DISTRICT_PEERS", unit_cost: r2(uc), peer_q1: r2(q1), peer_median: r2(median), peer_q3: r2(q3), peer_iqr: r2(iqr), upper_threshold: r2(thr), peer_count: n, sample_size: n, index_ratio: idx.index_ratio },
    [`project:${p.id}`],
    { method: tier === 2 ? "PEER_IQR" : "REGIONAL_PEER_IQR", tier, tier_label: tier === 3 ? "REGIONAL_PEERS" : "DISTRICT_PEERS", peer_scope: tier === 3 ? "STATE" : "DISTRICT", iqr_k: 1.5, sample_size: n, min_peers: 5,
      specification_matched: false, matching_criteria: [tier === 2 ? "district" : "state", "category", "unit_of_measure"], price_index: idx,
      caveats: tier === 3 ? ["District peer group too small; state-level peers used (lower confidence)."] : [] });
}
const costNA = (reason, peers = 3) => unavailable("COST_OUTLIER", "1.1.0", reason, {
  peer_count: peers, matching_criteria: ["district", "category", "unit_of_measure"], tiers_attempted: [{ tier: 2, scope: "DISTRICT", peer_count: peers, required: 5 }, { tier: 3, scope: "STATE", peer_count: peers + 1, required: 5 }],
  min_peers: 5, caveats: ["Unavailable is not zero: no risk score was produced."] });

function pay(p, spec) {
  const T = "PAYMENT_PROGRESS_GAP", V = "1.0.0";
  if (spec === "NA") return unavailable(T, V, "No reported physical progress is recorded, so payments cannot be compared with progress.");
  const [pr, gr, verified] = spec;
  const gap = pr - gr, score = r2(gap <= 0.1 ? 0 : clamp(((gap - 0.1) / 0.4) * 100));
  const paid = Number(p.sanctioned_amount) * pr;
  const reason = gap > 0.1
    ? `Recorded payments (${Math.round(pr * 100)}%) are ahead of reported physical progress (${Math.round(gr * 100)}%) by ${Math.round(gap * 100)} percentage points.`
    : `Recorded payments (${Math.round(pr * 100)}%) are not materially ahead of reported progress (${Math.round(gr * 100)}%).`;
  return D(T, V, true, reason, score, verified ? "MEDIUM" : "LOW",
    { payment_ratio: pr, physical_progress_ratio: gr, gap: r2(gap), cumulative_payments: r2(paid) },
    [`payment:pay-${p._n}-1`, `progress:prg-${p._n}-1`],
    { progress_used: verified ? "VERIFIED" : "UNVERIFIED", progress_date: "2026-11-18", gap_tolerance: 0.1, gap_full_score: 0.5,
      caveats: verified ? [] : ["Latest progress is unverified; the gap may change once verified."] });
}

function dup(p, spec) {
  const T = "DUPLICATE_SCOPE", V = "1.1.0";
  if (spec === "NA") return unavailable(T, V, "No comparable projects with usable text, location or timing in the same district.", { components_missing: ["geo", "time"], candidates_compared: 0 });
  const [score, match, missing = []] = spec;
  const comp = { text_score: 0.86, geo_score: 0.74, scope_score: 0.9, time_score: 0.7 };
  return D(T, V, true,
    score >= 25 ? `Candidate similarity with project SYN-PRJ-${String(match).padStart(3, "0")} is ${(score / 100).toFixed(2)} (text, location and scope overlap). This prompts verification only.`
      : `Closest comparable project SYN-PRJ-${String(match).padStart(3, "0")} shows low similarity (${(score / 100).toFixed(2)}).`,
    score, missing.length ? "LOW" : "MEDIUM",
    { candidate_score: Number((score / 100).toFixed(4)), matched_project_id: `prj-${String(match).padStart(3, "0")}`, matched_source_project_id: `SYN-PRJ-${String(match).padStart(3, "0")}`, ...comp, distance_km: 1.4 },
    [`project:prj-${String(match).padStart(3, "0")}`],
    { weights: PARAMETERS.duplicate_weights, components_used: ["text", "geo", "scope", "time"].filter((c) => !missing.includes(c)), components_missing: missing, radius_km: 2.0, candidates_compared: 6, cohort: "same district", far_apart_capped: false,
      caveats: ["Similarity is a prompt for verification, never a finding of duplication."] });
}

function conc(p, spec) {
  const T = "CONTRACTOR_CONCENTRATION", V = "1.0.0";
  if (spec === "NA") return unavailable(T, V, "Fewer than 5 projects with contractor-linked payments in the district and category cohort.", { min_cohort_projects: 5, cohort_projects: 3 });
  const [score, share] = spec;
  const c = CONTRACTORS.find((x) => x.id === `ctr-${p._ctr}`);
  const hhi = 0.2 + share * 0.5;
  return D(T, V, true,
    `Contractor ${c.source_contractor_id} holds ${Math.round(share * 100)}% of recorded payment value in the district and category cohort (HHI ${hhi.toFixed(2)}).`, score, share > 0.5 ? "MEDIUM" : "LOW",
    { hhi: Number(hhi.toFixed(4)), hhi_normalised: Number(((hhi - 0.2) / 0.8).toFixed(4)), contractor_value_share: share, contractor_project_share: Number((share * 0.8).toFixed(4)), contractors_in_cohort: 4, cohort_projects: 9 },
    [`contractor:${c.id}`, `payment:pay-${p._n}-1`],
    { cohort_level: "district_category", min_cohort_projects: 5, period: "all recorded payments", caveats: ["Not proof of collusion; compare with prior periods before drawing conclusions."] });
}

// ---- recipes per project number: [cost, pay, dup, conc] ----------------------------------------------------------
const T1R = { t: 1, id: "bm-roads", rate: "2400000.00", code: "SYN-BM-ROAD-01" };
const T1E = { t: 1, id: "bm-energy", rate: "32000.00", code: "SYN-BM-ENRG-01" };
const RECIPES = {
  1: [T1R, [0.45, 0.48, true], [6, 13], [12, 0.34]],
  2: [{ t: 2, tier: 2, median: 34000, q3: 36000, n: 12, index: true }, [1, 1, true], [0, 18], [10, 0.28]],
  3: [T1R, [0.85, 0.3, false], [72, 1], [62, 0.71]],
  5: [T1R, "NA", [4, 20], "NA"],
  6: [{ t: 2, tier: 2, median: 90000, q3: 98000, n: 8 }, [0.9, 0.95, true], [30, 21], [48, 0.55]],
  9: [T1E, [0.98, 0.7, false], [0, 2], [30, 0.4]],
  10: [{ t: 2, tier: 2, median: 2200000, q3: 2350000, n: 7 }, [0.3, 0.25, true], [40, 12], "NA"],
  14: [{ na: "x" }, [0.3, 0.22, false], "NA", [18, 0.3]],
  15: [{ t: 2, tier: 2, median: 2250000, q3: 2380000, n: 6 }, [0.55, 0.52, true], [35, 20], [40, 0.45]],
  16: [{ t: 2, tier: 2, median: 1700000, q3: 1900000, n: 10 }, [0.6, 0.55, true], [90, 17], [95, 0.82]],
  17: [{ t: 2, tier: 2, median: 1700000, q3: 1900000, n: 10 }, [0.62, 0.4, false], [88, 16], [95, 0.82]],
  18: [T1E, [1, 1, true], [0, 25], [8, 0.2]],
  20: [{ t: 2, tier: 2, median: 900000, q3: 940000, n: 5 }, [0.4, 0.42, true], [5, 5], [14, 0.3]],
  21: [{ t: 2, tier: 2, median: 2000000, q3: 2200000, n: 5 }, [0.9, 0.9, false], [28, 6], [30, 0.4]],
  22: [{ t: 2, tier: 2, median: 20000, q3: 21500, n: 9 }, [1, 1, true], [0, 19], [10, 0.25]],
  23: [{ t: 3, tier: 3, median: 3300000, q3: 3600000, n: 11 }, [0.35, 0.33, true], [3, 15], "NA"],
  25: [T1E, [0.5, 0.45, true], [0, 18], "NA"],
  26: [T1R, "NA", "NA", "NA"],
  27: [{ t: 2, tier: 2, median: 100000, q3: 104000, n: 6 }, [1, 1, true], [0, 6], [20, 0.3]],
};
Object.entries(EXTRA_RECIPES).forEach(([k, v]) => { RECIPES[k] = v; });
const HISTORY = { 3: 0.55, 9: 0.6, 16: 0.7 };

const checks = (p) => {
  const c = { sanctioned_amount: !!p.sanctioned_amount, quantity: !!p.quantity, unit_of_measure: !!p.unit_of_measure, estimated_amount: !!p.estimated_amount, latitude: !!p.latitude,
    start_date: !!p.start_date, expected_end_date: !!p.expected_end_date, description: !!p.description, payments_recorded: p.payments.length > 0,
    contractor_linked_payments: p.payments.length > 0, progress_reported: p.progress_updates.length > 0, verified_progress: p.progress_updates.some((x) => x.verification_status === "VERIFIED"),
    documents_referenced: p.documents.length > 0 };
  const score = Object.values(c).filter(Boolean).length / Object.keys(c).length;
  return { score: Number(score.toFixed(4)), missing: Object.keys(c).filter((k) => !c[k]).sort(), checks: c };
};

function assemble(p, recipe, version, scale, latest, assessedAt) {
  const [c, pa, du, co] = recipe;
  const dets = [
    c.na ? costNA("Unit cost cannot be calculated: sanctioned amount or quantity is missing.") : c.t === 1 || c.tier ? cost(p, c) : costNA("Fewer than 5 comparable projects (same district, category and unit)."),
    pay(p, pa), dup(p, du), conc(p, co),
  ].sort((a, b) => a.detector_type.localeCompare(b.detector_type));
  if (scale !== 1) dets.forEach((d) => { if (d.available) { d.normalised_score = r2(d.normalised_score * scale); d.severity = bandFor(d.normalised_score); } });
  const wAvail = dets.filter((d) => d.available).reduce((s, d) => s + WEIGHTS[d.detector_type], 0);
  const coverage = wAvail / 100;
  const insufficient = coverage < MIN_COVERAGE;
  const overall = insufficient ? null : r2(dets.filter((d) => d.available).reduce((s, d) => s + WEIGHTS[d.detector_type] * d.normalised_score, 0) / wAvail);
  const band = insufficient ? "NOT_ASSESSED" : bandFor(overall);
  const PRIORITY = { CRITICAL: "Review first", HIGH: "High review priority", MEDIUM: "Routine review", LOW: "Low review priority", NOT_ASSESSED: "Insufficient data - complete records before prioritising" };
  return {
    id: `ra-${p._n}-v${version}`, project_id: p.id, assessment_version: version, scoring_config_version: "demo-v2", overall_risk_score: overall, risk_band: band,
    coverage_score: coverage, data_completeness: checks(p), input_snapshot_hash: `sha256:${(p._n * 7919).toString(16).padStart(8, "0")}${"ab12cd34".repeat(7)}`,
    status: insufficient ? "INSUFFICIENT_DATA" : "COMPLETE", is_latest: latest, assessed_by: "usr-aud", assessed_at: assessedAt,
    review_priority: PRIORITY[band], detectors: dets,
    triggered_signals: dets.filter((d) => d.available && d.normalised_score >= 25).map((d) => d.detector_type),
    limitations: [...dets.filter((d) => !d.available).map((d) => `${d.detector_type}: ${d.reason}`), ...dets.filter((d) => d.available && d.confidence === "LOW").map((d) => `${d.detector_type}: low confidence`)],
    scoring_config: { version: "demo-v2", weights: WEIGHTS, bands: BANDS, min_coverage: MIN_COVERAGE, notes: NOTES },
  };
}

/** All assessments (latest + history) for the given projects, newest version first per project. */
export function buildAssessments(projects) {
  const out = [];
  projects.forEach((p) => {
    const r = RECIPES[p._n];
    if (!r) return;
    const hist = HISTORY[p._n];
    out.push(assemble(p, r, hist ? 2 : 1, 1, true, "2026-12-02T10:15:00Z"));
    if (hist) out.push(assemble(p, r, 1, hist, false, "2026-10-14T10:15:00Z"));
  });
  return out;
}
export { assemble, RECIPES };
