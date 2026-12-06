// Pure helpers for rendering risk assessments and detector results (shapes from backend detectors/*.py).
import { getLang, tr } from "../app/lang";
import { getDetectorInfo, labelRiskBand } from "./constants";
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

export function bandLabel(band, lang = getLang()) {
  return labelRiskBand(band, lang);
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
export function scoreText(assessment, lang = getLang()) {
  const a = assessment || {};
  if (a.overall_risk_score === null || a.overall_risk_score === undefined) return tr("commonUnavailable", null, lang);
  const s = formatScore(a.overall_risk_score);
  return isPartialScore(a) ? `${s} - ${tr("riskPartialScore", null, lang)}` : s;
}

export function detectorLabel(type, lang = getLang()) {
  return getDetectorInfo(type, lang)?.label || type || "-";
}

function tierText(tier, lang) {
  if (tier === 1) return tr("riskTier1", null, lang);
  if (tier === 2) return tr("riskTier2", null, lang);
  if (tier === 3) return tr("riskTier3", null, lang);
  return tr("commonUnknown", null, lang);
}

function costRows(m, c, lang) {
  const rows = [row(tr("riskFieldBasis", null, lang), tierText(m.tier, lang), c.tier_label || null)];
  rows.push(row(tr("riskFieldUnitCost", null, lang), formatINR(m.unit_cost, { full: true, lang })));
  if (m.tier === 1) {
    rows.push(row(tr("riskFieldBenchmarkRate", null, lang), formatINR(m.benchmark_rate, { full: true, lang }), c.benchmark_source));
    rows.push(row(tr("riskFieldRatioToBenchmark", null, lang), `${formatNumber(m.ratio, 2)}×`));
    if (c.benchmark_match) rows.push(row(tr("riskFieldBenchmarkMatchLevel", null, lang), String(c.benchmark_match).replace(/_/g, " ").toLowerCase()));
    if (c.benchmark_reference_code) rows.push(row(tr("riskFieldReferenceCode", null, lang), c.benchmark_reference_code));
    if (c.benchmark_synthetic) rows.push(row(tr("riskFieldBenchmarkData", null, lang), tr("riskBenchmarkSyntheticVal", null, lang), tr("riskBenchmarkSyntheticNote", null, lang)));
  } else {
    rows.push(row(tr("riskFieldPeerCount", null, lang), formatNumber(m.peer_count, 0), c.min_peers ? tr("riskAtLeastRequired", { n: c.min_peers }, lang) : null));
    rows.push(row(tr("riskFieldPeerQ1", null, lang), formatINR(m.peer_q1, { full: true, lang })));
    rows.push(row(tr("riskFieldPeerMedian", null, lang), formatINR(m.peer_median, { full: true, lang })));
    rows.push(row(tr("riskFieldPeerQ3", null, lang), formatINR(m.peer_q3, { full: true, lang })));
    rows.push(row(tr("riskFieldUpperThreshold", null, lang), formatINR(m.upper_threshold, { full: true, lang }), c.iqr_k ? `Q3 + ${c.iqr_k} × IQR` : null));
    if (c.specification_matched !== undefined) {
      rows.push(row(tr("riskFieldSpecMatched", null, lang), c.specification_matched ? tr("commonYes", null, lang) : tr("commonNo", null, lang), tr("riskSpecMatchedNote", null, lang)));
    }
    const idx = c.price_index;
    if (m.index_ratio !== null && m.index_ratio !== undefined) {
      rows.push(
        row(
          tr("riskFieldPriceIndexAdj", null, lang),
          `×${formatNumber(m.index_ratio, 3)}`,
          idx?.index_name ? tr("riskPriceIndexNote", { name: idx.index_name, period: idx.target_period, adj: idx.peers_adjusted, total: idx.peers_total }, lang) : null
        )
      );
    } else {
      rows.push(row(tr("riskFieldPriceIndexAdj", null, lang), tr("riskNotApplied", null, lang), idx?.reason || null));
    }
  }
  return rows;
}

function paymentRows(m, c, lang) {
  return [
    row(tr("riskFieldCumPayments", null, lang), formatINR(m.cumulative_payments, { full: true, lang })),
    row(tr("riskFieldPaidVsSanctioned", null, lang), formatPercent(m.payment_ratio)),
    row(tr("riskFieldReportedProgress", null, lang), formatPercent(m.physical_progress_ratio), c.progress_used ? tr("riskProgressUsedNote", { val: String(c.progress_used).toLowerCase() }, lang) : null),
    row(tr("riskFieldGap", null, lang), formatPercent(m.gap, { digits: 1 }), c.gap_tolerance !== undefined ? tr("riskGapToleranceNote", { tol: formatPercent(c.gap_tolerance), full: formatPercent(c.gap_full_score) }, lang) : null),
    ...(c.progress_date ? [row(tr("riskFieldProgressDate", null, lang), c.progress_date)] : []),
  ];
}

const SUB_KEYS = { text: "riskSubText", geo: "riskSubGeo", scope: "riskSubScope", time: "riskSubTime" };

function duplicateRows(m, c, lang) {
  const w = c.weights || {};
  const rows = [
    row(tr("riskFieldClosestProject", null, lang), m.matched_source_project_id || m.matched_project_id || "-"),
    row(tr("riskFieldCombinedSimilarity", null, lang), formatPercent(m.candidate_score)),
  ];
  ["text", "geo", "scope", "time"].forEach((k) => {
    const lbl = tr(SUB_KEYS[k], null, lang);
    const v = m[`${k}_score`];
    if (v !== undefined) rows.push(row(lbl, formatPercent(v), w[k] !== undefined ? tr("riskWeightNote", { w: w[k] }, lang) : null));
    else rows.push(row(lbl, tr("commonUnavailable", null, lang), tr("riskMissingExcluded", null, lang)));
  });
  rows.push(row(tr("riskFieldDistance", null, lang), m.distance_km === null || m.distance_km === undefined ? tr("commonUnknown", null, lang) : formatKm(m.distance_km, 2, lang), c.radius_km ? tr("riskSearchRadiusNote", { km: formatKm(c.radius_km, 1, lang) }, lang) : null));
  if (c.candidates_compared !== undefined) rows.push(row(tr("riskFieldProjectsCompared", null, lang), formatNumber(c.candidates_compared, 0), c.cohort));
  if (c.far_apart_capped) rows.push(row(tr("riskFieldCapApplied", null, lang), tr("commonYes", null, lang), tr("riskCapNote", null, lang)));
  return rows;
}

function concentrationRows(m, c, lang) {
  return [
    row(tr("riskFieldContractorValueShare", null, lang), formatPercent(m.contractor_value_share)),
    row(tr("riskFieldContractorProjectShare", null, lang), formatPercent(m.contractor_project_share)),
    row(tr("riskFieldHhi", null, lang), formatNumber(m.hhi, 3), tr("riskHhiNote", null, lang)),
    row(tr("riskFieldHhiNorm", null, lang), formatNumber(m.hhi_normalised, 3)),
    row(tr("riskFieldContractorsInCohort", null, lang), formatNumber(m.contractors_in_cohort, 0)),
    row(tr("riskFieldProjectsInCohort", null, lang), formatNumber(m.cohort_projects, 0), c.cohort_level ? String(c.cohort_level).replace(/_/g, " + ") : null),
  ];
}

/**
 * Structured rows for a detector result ({detector_type, available, raw_metric, calculation_metadata, reason}).
 * Returns [{label, value, note}]. Unavailable detectors return a single "Not available" row with the reason.
 */
export function describeDetector(result, lang = getLang()) {
  if (!result) return [];
  if (!result.available) {
    return [row(tr("riskFieldStatus", null, lang), tr("commonUnavailable", null, lang), result.reason || tr("riskDefaultUnavailableNote", null, lang))];
  }
  const m = result.raw_metric || {};
  const c = result.calculation_metadata || {};
  switch (result.detector_type) {
    case "COST_OUTLIER":
      return costRows(m, c, lang);
    case "PAYMENT_PROGRESS_GAP":
      return paymentRows(m, c, lang);
    case "DUPLICATE_SCOPE":
      return duplicateRows(m, c, lang);
    case "CONTRACTOR_CONCENTRATION":
      return concentrationRows(m, c, lang);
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
