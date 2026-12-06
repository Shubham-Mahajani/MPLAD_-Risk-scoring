import { memo, useState } from "react";
import { Link } from "react-router-dom";
import { Badge, ProgressBar, humanize } from "../../shared/ui";
import { getLang, useLang } from "../../app/lang";
import { getDetectorInfo, labelConfidence, labelRiskBand } from "../../shared/constants";
import PeerStrip from "./PeerStrip";
import "./panel.css";

export const BAND_TONE = { CRITICAL: "crit", HIGH: "high", MEDIUM: "warn", LOW: "ok", NOT_ASSESSED: "muted", INSUFFICIENT_DATA: "muted" };
export const detectorLabel = (type, lang = getLang()) => getDetectorInfo(type, lang)?.label || humanize(type);

const inr = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? "—"
  : `₹${Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`);
const pct = (v, d = 0) => (v === null || v === undefined ? "—" : `${(Number(v) * 100).toFixed(d)}%`);
const num = (v, d = 2) => (v === null || v === undefined ? "—" : Number(v).toFixed(d));

function ScoreBarImpl({ value }) {
  const { t } = useLang();
  if (value === null || value === undefined) return <span className="muted small">{t("commonUnavailable")}</span>;
  const v = Number(value);
  return (
    <span className="scorewrap" title={`${v} / 100`}>
      <span className="scorebar"><span className="scorebar-fill" style={{ width: `${v}%` }} /></span>
      <span className="num small">{v.toFixed(1)}</span>
    </span>
  );
}

const FORMULA_KEYS = {
  COST_OUTLIER: ["dcFormulaCost1", "dcFormulaCost2", "dcFormulaCost3", "dcFormulaCost4"],
  PAYMENT_PROGRESS_GAP: ["dcFormulaPay1", "dcFormulaPay2", "dcFormulaPay3"],
  DUPLICATE_SCOPE: ["dcFormulaDup1", "dcFormulaDup2", "dcFormulaDup3"],
  CONTRACTOR_CONCENTRATION: ["dcFormulaConc1", "dcFormulaConc2", "dcFormulaConc3"],
};

function Row({ label, children, testId }) {
  return <div className="dm-row" data-testid={testId}><dt>{label}</dt><dd>{children}</dd></div>;
}

function CostOutlier({ m, meta, t }) {
  const tier = m.tier;
  const idx = meta.price_index;
  const tierText = tier === 1 ? t("dcTier1") : tier === 2 ? t("dcTier2") : tier === 3 ? t("dcTier3") : t("dcTierN", { tier });
  return (
    <div className="dm" data-testid="math-cost-outlier">
      <p className="dm-tier"><Badge tone={tier === 3 ? "warn" : "info"}>{tierText}</Badge></p>
      <dl className="dm-list">
        <Row label={t("dcUnitCost")}>{inr(m.unit_cost)}</Row>
        {tier === 1 ? (
          <>
            <Row label={t("riskFieldBenchmarkRate")}>{inr(m.benchmark_rate)}{meta.benchmark_source ? <span className="muted small"> · {meta.benchmark_source}</span> : null}</Row>
            <Row label={t("riskFieldRatioToBenchmark")}>{num(m.ratio, 2)}×</Row>
          </>
        ) : (
          <>
            <Row label={t("dcSampleSize")}>{t("dcPeerProjects", { n: m.sample_size ?? m.peer_count })}{meta.min_peers ? t("dcMinimumPeers", { n: meta.min_peers }) : ""}</Row>
            <Row label={t("dcIqrK")}>{meta.iqr_k ?? "—"}</Row>
          </>
        )}
        <Row label={t("riskFieldPriceIndexAdj")}>
          {idx?.applied
            ? t("dcIndexApplied", { name: idx.index_name, period: idx.target_period, ratio: num(idx.index_ratio, 3), adj: idx.peers_adjusted, total: idx.peers_total })
            : tier === 1 ? t("dcIndexBenchNote") : t("dcIndexNoneNote")}
        </Row>
      </dl>
      <PeerStrip m={m} />
    </div>
  );
}

function PaymentProgress({ m, meta, confidence, lang, t }) {
  const gapPts = Number(m.gap) * 100;
  const progBasis = meta.progress_used === "VERIFIED" ? t("rpPeerPayBasisVerified") : meta.progress_used === "REPORTED" ? t("rpPeerPayBasisReported") : humanize(meta.progress_used);
  return (
    <div className="dm" data-testid="math-payment-progress">
      <ProgressBar value={Number(m.payment_ratio) * 100} label={t("dcPayPctSanctioned")} tone="warn" />
      <ProgressBar value={Number(m.physical_progress_ratio) * 100} label={t("riskFieldReportedProgress")} tone="ok" />
      <dl className="dm-list">
        <Row label={t("dcGapLabel")}>{t("dcGapText", { sign: gapPts >= 0 ? "+" : "", pts: gapPts.toFixed(1), tol: pct(meta.gap_tolerance), full: pct(meta.gap_full_score) })}</Row>
        <Row label={t("riskFieldCumPayments")}>{inr(m.cumulative_payments)}</Row>
        <Row label={t("dcProgressUsed")}>{progBasis} · {t("dcReportedAt")} {meta.progress_date || "—"}</Row>
        <Row label={t("dcConfidence")}>{labelConfidence(confidence, lang)}{confidence === "LOW" ? t("dcLowConfNote") : ""}</Row>
      </dl>
    </div>
  );
}

function DuplicateScope({ m, meta, lang, t }) {
  const parts = [["text_score", t("dcTextTfidf"), "text"], ["geo_score", t("dcGeography"), "geo"], ["scope_score", t("dcScope"), "scope"], ["time_score", t("dcTimeOverlap"), "time"]];
  const weights = meta.weights || {};
  return (
    <div className="dm" data-testid="math-duplicate-scope">
      <p className="small">{t("dcClosestMatch")} {m.matched_project_id
        ? <Link to={`/projects/${m.matched_project_id}`} data-testid="duplicate-match-link">{m.matched_source_project_id || t("dcMatchedProjectFallback")}</Link>
        : "—"}{t("dcComparedSuffix", { n: meta.candidates_compared ?? "—", cohort: meta.cohort || t("dcSameDistrict") })}</p>
      <dl className="dm-list">
        {parts.map(([k, label, wk]) => (
          m[k] !== undefined && m[k] !== null
            ? <Row key={k} label={label}>{num(m[k], 2)} <span className="muted small">{t("dcWeightMult", { w: weights[wk] ?? "—" })}</span></Row>
            : <Row key={k} label={label}><span className="muted">{t("dcUnavailExcluded")}</span></Row>
        ))}
        <Row label={t("riskFieldDistance")}>
          {m.distance_km !== null && m.distance_km !== undefined
            ? (lang === "hi" ? `${num(m.distance_km, 2)} किमी (दायरा ${meta.radius_km} किमी)` : t("dcDistanceRadius", { d: num(m.distance_km, 2), r: meta.radius_km }))
            : t("commonUnknown")}
        </Row>
        <Row label={t("dcWeightedCandidateScore")}>{num(m.candidate_score, 3)}</Row>
      </dl>
      {meta.far_apart_capped && <p className="notice warn small" data-testid="far-apart-capped">{t("dcFarApartCapped")}</p>}
    </div>
  );
}

function Concentration({ m, meta, t }) {
  return (
    <div className="dm" data-testid="math-concentration">
      <dl className="dm-list">
        <Row label={t("riskFieldHhi")}>{t("dcHhiVal", { hhi: num(m.hhi, 3), norm: num(m.hhi_normalised, 3) })}</Row>
        <Row label={t("riskFieldContractorValueShare")}>{pct(m.contractor_value_share)}</Row>
        <Row label={t("riskFieldContractorProjectShare")}>{pct(m.contractor_project_share)}</Row>
        <Row label={t("dcCohort")}>{t("dcCohortMeta", { level: humanize(String(meta.cohort_level || "").replace(/_/g, " ")), projects: m.cohort_projects, contractors: m.contractors_in_cohort })}</Row>
        <Row label={t("dcPeriod")}>{meta.period || "—"}</Row>
      </dl>
    </div>
  );
}

function Math_({ d, lang, t }) {
  const m = d.raw_metric || {};
  const meta = d.calculation_metadata || {};
  switch (d.detector_type) {
    case "COST_OUTLIER": return <CostOutlier m={m} meta={meta} t={t} />;
    case "PAYMENT_PROGRESS_GAP": return <PaymentProgress m={m} meta={meta} confidence={d.confidence} lang={lang} t={t} />;
    case "DUPLICATE_SCOPE": return <DuplicateScope m={m} meta={meta} lang={lang} t={t} />;
    case "CONTRACTOR_CONCENTRATION": return <Concentration m={m} meta={meta} t={t} />;
    default: return null;
  }
}

function DetectorCardImpl({ d, weight }) {
  const { lang, t } = useLang();
  const [open, setOpen] = useState(false);
  const formulaKeys = FORMULA_KEYS[d.detector_type];
  const caveats = d.calculation_metadata?.caveats || [];
  const confText = labelConfidence(d.confidence, lang).toLowerCase();
  return (
    <div className={`detector${d.available ? "" : " unavailable"}`} data-testid={`detector-${d.detector_type}`}>
      <div className="detector-head">
        <strong>{detectorLabel(d.detector_type, lang)}</strong>
        <span className="muted small">{weight != null ? t("dcWeightVersion", { w: weight }) : ""}v{d.detector_version}</span>
      </div>
      <div className="detector-score">
        <ScoreBar value={d.normalised_score} />
        {d.available ? <Badge tone={BAND_TONE[d.severity]}>{labelRiskBand(d.severity, lang)}</Badge> : <Badge tone="muted">{t("dcUnavailNotZero")}</Badge>}
        {d.available && <span className="small muted">{t("dcConfidenceLower", { conf: confText })}</span>}
      </div>
      <p className="small">{d.reason}</p>
      {d.available && <Math_ d={d} lang={lang} t={t} />}
      {caveats.length > 0 && <ul className="caveats small">{caveats.map((c, i) => <li key={`${i}-${c}`}>{c}</li>)}</ul>}
      {formulaKeys && (
        <div className="how">
          <button type="button" className="btn btn-ghost btn-sm" aria-expanded={open} onClick={() => setOpen((o) => !o)} data-testid={`how-${d.detector_type}`}>
            {open ? t("rqHide") : t("dcHowCalculated")}
          </button>
          {open && <ul className="small how-list">{formulaKeys.map((fk) => <li key={fk}>{t(fk)}</li>)}</ul>}
        </div>
      )}
      {d.evidence_refs?.length > 0 && (
        <div className="mono small muted refs">{t("dcEvidenceLabel")} {d.evidence_refs.slice(0, 6).join(", ")}{d.evidence_refs.length > 6 ? ` +${d.evidence_refs.length - 6}` : ""}</div>
      )}
    </div>
  );
}

export const DetectorCard = memo(DetectorCardImpl);
export const ScoreBar = memo(ScoreBarImpl);
export default memo(DetectorCardImpl);
