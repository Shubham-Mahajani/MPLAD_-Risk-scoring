// Pure helpers for rendering risk assessments and detector results (shapes from backend detectors/*.py).
import { DETECTORS, RISK_BAND_LABELS } from "./constants";
import { formatINR, formatKm, formatNumber, formatPercent, formatScore, toNumber } from "./format";

const row = (label, value, note) => ({ label, value: value ?? "-", note: note || null });

/** Badge tone for a risk band: success | warning | danger | critical | neutral. */
export function bandTone(band) {
  switch (band) {
    case "LOW":
      return "success";
    case "MEDIUM":
      return "warning";
    case "HIGH":
      return "danger";
    case "CRITICAL":
      return "critical";
    default:
      return "neutral";
  }
}

export function bandLabel(band) {
  return RISK_BAND_LABELS[band] || band || "-";
}

/** Assessment below minimum coverage that still carries a (partial) score. */
export function isPartialScore(assessment) {
  const a = assessment || {};
  return (
    (a.status === "INSUFFICIENT_DATA" || a.status === "NOT_ASSESSED" || a.risk_band === "NOT_ASSESSED") &&
    a.overall_risk_score !== null &&
    a.overall_risk_score !== undefined
  );
}

export const PARTIAL_SCORE_LABEL = "Partial (below min coverage)";

/** One-line score text: "42.5", "42.5 - Partial (below min coverage)" or "Unavailable". */
export function scoreText(assessment) {
  const a = assessment || {};
  if (a.overall_risk_score === null || a.overall_risk_score === undefined) return "Unavailable";
  const s = formatScore(a.overall_risk_score);
  return isPartialScore(a) ? `${s} - ${PARTIAL_SCORE_LABEL}` : s;
}

export function detectorLabel(type) {
  return DETECTORS[type]?.label || type || "-";
}

const TIER_TEXT = {
  1: "Tier 1: reference benchmark",
  2: "Tier 2: same-district peers",
  3: "Tier 3: regional (state) peers, lower confidence",
};

function costRows(m, c) {
  const rows = [row("Basis", TIER_TEXT[m.tier] || "Unknown", c.tier_label || null)];
  rows.push(row("Project unit cost", formatINR(m.unit_cost, { full: true })));
  if (m.tier === 1) {
    rows.push(row("Benchmark rate", formatINR(m.benchmark_rate, { full: true }), c.benchmark_source));
    rows.push(row("Ratio to benchmark", `${formatNumber(m.ratio, 2)}×`));
    if (c.benchmark_match) rows.push(row("Benchmark match level", String(c.benchmark_match).replace(/_/g, " ").toLowerCase()));
    if (c.benchmark_reference_code) rows.push(row("Reference code", c.benchmark_reference_code));
    if (c.benchmark_synthetic) rows.push(row("Benchmark data", "Synthetic demo data", "Not an official Schedule of Rates."));
  } else {
    rows.push(row("Peer count", formatNumber(m.peer_count, 0), c.min_peers ? `At least ${c.min_peers} required` : null));
    rows.push(row("Peer Q1", formatINR(m.peer_q1, { full: true })));
    rows.push(row("Peer median", formatINR(m.peer_median, { full: true })));
    rows.push(row("Peer Q3", formatINR(m.peer_q3, { full: true })));
    rows.push(row("Upper threshold", formatINR(m.upper_threshold, { full: true }), c.iqr_k ? `Q3 + ${c.iqr_k} × IQR` : null));
    if (c.specification_matched !== undefined) {
      rows.push(row("Specification matched", c.specification_matched ? "Yes" : "No", "Otherwise matched on category and unit only."));
    }
    const idx = c.price_index;
    if (m.index_ratio !== null && m.index_ratio !== undefined) {
      rows.push(
        row(
          "Price-index adjustment",
          `×${formatNumber(m.index_ratio, 3)}`,
          idx?.index_name ? `${idx.index_name} to ${idx.target_period}; ${idx.peers_adjusted} of ${idx.peers_total} peers adjusted` : null
        )
      );
    } else {
      rows.push(row("Price-index adjustment", "Not applied", idx?.reason || null));
    }
  }
  return rows;
}

function paymentRows(m, c) {
  return [
    row("Cumulative payments", formatINR(m.cumulative_payments, { full: true })),
    row("Paid vs sanctioned", formatPercent(m.payment_ratio)),
    row("Reported physical progress", formatPercent(m.physical_progress_ratio), c.progress_used ? `${String(c.progress_used).toLowerCase()} progress` : null),
    row("Gap (payment ahead of progress)", formatPercent(m.gap, { digits: 1 }), c.gap_tolerance !== undefined ? `Tolerance ${formatPercent(c.gap_tolerance)}, full score at ${formatPercent(c.gap_full_score)}` : null),
    ...(c.progress_date ? [row("Progress date", c.progress_date)] : []),
  ];
}

const SUB_LABELS = { text: "Text similarity", geo: "Location proximity", scope: "Scope similarity", time: "Date overlap" };

function duplicateRows(m, c) {
  const w = c.weights || {};
  const rows = [
    row("Closest project", m.matched_source_project_id || m.matched_project_id || "-"),
    row("Combined similarity", formatPercent(m.candidate_score)),
  ];
  ["text", "geo", "scope", "time"].forEach((k) => {
    const v = m[`${k}_score`];
    if (v !== undefined) rows.push(row(SUB_LABELS[k], formatPercent(v), w[k] !== undefined ? `Weight ${w[k]}` : null));
    else rows.push(row(SUB_LABELS[k], "Unavailable", "Missing data; excluded from the comparison."));
  });
  rows.push(row("Distance", m.distance_km === null || m.distance_km === undefined ? "Unknown" : formatKm(m.distance_km), c.radius_km ? `Search radius ${formatKm(c.radius_km, 1)}` : null));
  if (c.candidates_compared !== undefined) rows.push(row("Projects compared", formatNumber(c.candidates_compared, 0), c.cohort));
  if (c.far_apart_capped) rows.push(row("Cap applied", "Yes", "Similar description but far apart; score capped."));
  return rows;
}

function concentrationRows(m, c) {
  return [
    row("Contractor share of payment value", formatPercent(m.contractor_value_share)),
    row("Contractor share of projects", formatPercent(m.contractor_project_share)),
    row("HHI", formatNumber(m.hhi, 3), "Herfindahl-Hirschman index, 0 to 1; higher means more concentrated."),
    row("HHI (normalised)", formatNumber(m.hhi_normalised, 3)),
    row("Contractors in cohort", formatNumber(m.contractors_in_cohort, 0)),
    row("Projects in cohort", formatNumber(m.cohort_projects, 0), c.cohort_level ? String(c.cohort_level).replace(/_/g, " + ") : null),
  ];
}

/**
 * Structured rows for a detector result ({detector_type, available, raw_metric, calculation_metadata, reason}).
 * Returns [{label, value, note}]. Unavailable detectors return a single "Not available" row with the reason.
 */
export function describeDetector(result) {
  if (!result) return [];
  if (!result.available) {
    return [row("Status", "Unavailable", result.reason || "Not enough data. Unavailable is not zero risk.")];
  }
  const m = result.raw_metric || {};
  const c = result.calculation_metadata || {};
  switch (result.detector_type) {
    case "COST_OUTLIER":
      return costRows(m, c);
    case "PAYMENT_PROGRESS_GAP":
      return paymentRows(m, c);
    case "DUPLICATE_SCOPE":
      return duplicateRows(m, c);
    case "CONTRACTOR_CONCENTRATION":
      return concentrationRows(m, c);
    default:
      return Object.entries(m).map(([k, v]) => row(k.replace(/_/g, " "), String(v)));
  }
}

/** Caveats / limitations shown beneath a detector. */
export function detectorCaveats(result) {
  const c = result?.calculation_metadata?.caveats;
  return Array.isArray(c) ? c : [];
}

/** Detector result's normalised score as a number, or null when unavailable. */
export function detectorScore(result) {
  return result?.available ? toNumber(result.normalised_score) : null;
}

/** Sort detector results into the canonical display order. */
export function sortDetectors(results) {
  const order = ["COST_OUTLIER", "PAYMENT_PROGRESS_GAP", "DUPLICATE_SCOPE", "CONTRACTOR_CONCENTRATION"];
  return [...(results || [])].sort((a, b) => order.indexOf(a.detector_type) - order.indexOf(b.detector_type));
}
