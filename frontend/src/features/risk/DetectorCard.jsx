import { memo, useState } from "react";
import { Link } from "react-router-dom";
import { Badge, ProgressBar, humanize } from "../../shared/ui";
import "./panel.css";

export const BAND_TONE = { CRITICAL: "crit", HIGH: "high", MEDIUM: "warn", LOW: "ok", NOT_ASSESSED: "muted", INSUFFICIENT_DATA: "muted" };
const DETECTOR_LABEL = {
  COST_OUTLIER: "Cost outlier", PAYMENT_PROGRESS_GAP: "Payment vs physical progress",
  DUPLICATE_SCOPE: "Duplicate scope", CONTRACTOR_CONCENTRATION: "Contractor concentration",
};
export const detectorLabel = (t) => DETECTOR_LABEL[t] || humanize(t);

const inr = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? "—"
  : `₹${Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`);
const pct = (v, d = 0) => (v === null || v === undefined ? "—" : `${(Number(v) * 100).toFixed(d)}%`);
const num = (v, d = 2) => (v === null || v === undefined ? "—" : Number(v).toFixed(d));

function ScoreBarImpl({ value }) {
  if (value === null || value === undefined) return <span className="muted small">Unavailable</span>;
  const v = Number(value);
  return (
    <span className="scorewrap" title={`${v} / 100`}>
      <span className="scorebar"><span className="scorebar-fill" style={{ width: `${v}%` }} /></span>
      <span className="num small">{v.toFixed(1)}</span>
    </span>
  );
}

const FORMULAS = {
  COST_OUTLIER: [
    "Unit cost = sanctioned amount ÷ quantity.",
    "Tier 1 (labelled benchmark): score = (unit cost ÷ benchmark rate − 1) × 100, capped between 0 and 100.",
    "Tier 2/3 (district or regional peers): peers' unit costs give Q1, median, Q3 and an upper threshold = Q3 + k × IQR. At or below the median scores 0; median to Q3 scores 0–25; Q3 to threshold 25–50; above the threshold 50–100.",
    "Peer costs are adjusted by a price index only when index values exist for both periods.",
  ],
  PAYMENT_PROGRESS_GAP: [
    "Payment ratio = cumulative payments ÷ sanctioned amount. Progress ratio = latest (preferably verified) physical progress.",
    "Gap = payment ratio − progress ratio. Score = (gap − tolerance) ÷ (full-score gap − tolerance) × 100, capped between 0 and 100.",
    "Staged payments, advances, retention and reporting lag can legitimately explain a gap.",
  ],
  DUPLICATE_SCOPE: [
    "Each other project in the district is compared on text (TF-IDF cosine), geography (1 − distance ÷ radius), scope (category and quantity) and date overlap.",
    "Candidate score = weighted average of the available components; the closest candidate sets the score. Matches far outside the radius are capped.",
    "A high similarity is a prompt for verification, never a finding of duplication.",
  ],
  CONTRACTOR_CONCENTRATION: [
    "Contractors' payment value shares in the district (+ category) cohort give a Herfindahl-Hirschman Index (HHI = sum of squared shares).",
    "Normalised HHI = (HHI − 1/n) ÷ (1 − 1/n). Score = 100 × normalised HHI × (this contractor's share ÷ largest share).",
    "Concentration can reflect legitimate market structure.",
  ],
};

function Row({ label, children, testId }) {
  return <div className="dm-row" data-testid={testId}><dt>{label}</dt><dd>{children}</dd></div>;
}

function RangeBar({ m }) {
  const pts = [m.unit_cost, m.peer_q1, m.peer_median, m.peer_q3, m.upper_threshold].map(Number);
  if (pts.some((x) => Number.isNaN(x))) return null;
  const max = Math.max(...pts) * 1.08 || 1;
  const x = (v) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
  const text = `Unit cost ${inr(m.unit_cost)} against peer Q1 ${inr(m.peer_q1)}, median ${inr(m.peer_median)}, Q3 ${inr(m.peer_q3)}, upper threshold ${inr(m.upper_threshold)}.`;
  return (
    <figure className="rangebar" data-testid="cost-range-bar">
      <div className="rangebar-track" role="img" aria-label={text}>
        <span className="rangebar-iqr" style={{ left: x(m.peer_q1), width: `calc(${x(m.peer_q3)} - ${x(m.peer_q1)})` }} />
        <span className="rangebar-tick" style={{ left: x(m.peer_median) }} />
        <span className="rangebar-tick thr" style={{ left: x(m.upper_threshold) }} />
        <span className="rangebar-marker" style={{ left: x(m.unit_cost) }} />
      </div>
      <figcaption className="small muted">
        <span className="rb-key iqr" /> Q1–Q3 ({inr(m.peer_q1)} – {inr(m.peer_q3)}) · median {inr(m.peer_median)} · threshold {inr(m.upper_threshold)} · <span className="rb-key proj" /> this project {inr(m.unit_cost)}
      </figcaption>
    </figure>
  );
}

const TIER_TEXT = { 1: "Tier 1 — labelled benchmark", 2: "Tier 2 — same-district peers", 3: "Tier 3 — regional peers (lower confidence)" };

function CostOutlier({ m, meta }) {
  const tier = m.tier;
  const idx = meta.price_index;
  return (
    <div className="dm" data-testid="math-cost-outlier">
      <p className="dm-tier"><Badge tone={tier === 3 ? "warn" : "info"}>{TIER_TEXT[tier] || `Tier ${tier}`}</Badge></p>
      <dl className="dm-list">
        <Row label="Unit cost">{inr(m.unit_cost)}</Row>
        {tier === 1 ? (
          <>
            <Row label="Benchmark rate">{inr(m.benchmark_rate)}{meta.benchmark_source ? <span className="muted small"> · {meta.benchmark_source}</span> : null}</Row>
            <Row label="Ratio to benchmark">{num(m.ratio, 2)}×</Row>
          </>
        ) : (
          <>
            <Row label="Sample size">{m.sample_size ?? m.peer_count} peer projects{meta.min_peers ? ` (minimum ${meta.min_peers})` : ""}</Row>
            <Row label="IQR multiplier k">{meta.iqr_k ?? "—"}</Row>
          </>
        )}
        <Row label="Price-index adjustment">
          {idx?.applied
            ? `${idx.index_name} to ${idx.target_period}; median ratio ${num(idx.index_ratio, 3)} (${idx.peers_adjusted}/${idx.peers_total} peers adjusted)`
            : tier === 1 ? "Benchmark rate taken as in force for the project period." : "No price-index time adjustment was applied."}
        </Row>
      </dl>
      {tier !== 1 && <RangeBar m={m} />}
    </div>
  );
}

function PaymentProgress({ m, meta, confidence }) {
  const gapPts = Number(m.gap) * 100;
  return (
    <div className="dm" data-testid="math-payment-progress">
      <ProgressBar value={Number(m.payment_ratio) * 100} label="Payments as % of sanctioned" tone="warn" />
      <ProgressBar value={Number(m.physical_progress_ratio) * 100} label="Reported physical progress" tone="ok" />
      <dl className="dm-list">
        <Row label="Gap">{gapPts >= 0 ? "+" : ""}{gapPts.toFixed(1)} percentage points (tolerance {pct(meta.gap_tolerance)}, full score at {pct(meta.gap_full_score)})</Row>
        <Row label="Cumulative payments">{inr(m.cumulative_payments)}</Row>
        <Row label="Progress used">{humanize(meta.progress_used)} · reported {meta.progress_date || "—"}</Row>
        <Row label="Confidence">{humanize(confidence)}{confidence === "LOW" ? " — progress may be unverified or stale" : ""}</Row>
      </dl>
    </div>
  );
}

function DuplicateScope({ m, meta }) {
  const parts = [["text_score", "Text (TF-IDF)", "text"], ["geo_score", "Geography", "geo"], ["scope_score", "Scope", "scope"], ["time_score", "Time overlap", "time"]];
  const weights = meta.weights || {};
  return (
    <div className="dm" data-testid="math-duplicate-scope">
      <p className="small">Closest match: {m.matched_project_id
        ? <Link to={`/projects/${m.matched_project_id}`} data-testid="duplicate-match-link">{m.matched_source_project_id || "matched project"}</Link>
        : "—"} · {meta.candidates_compared ?? "—"} compared ({meta.cohort || "same district"})</p>
      <dl className="dm-list">
        {parts.map(([k, label, wk]) => (
          m[k] !== undefined && m[k] !== null
            ? <Row key={k} label={label}>{num(m[k], 2)} <span className="muted small">× weight {weights[wk] ?? "—"}</span></Row>
            : <Row key={k} label={label}><span className="muted">Unavailable (excluded from average)</span></Row>
        ))}
        <Row label="Distance">{m.distance_km !== null && m.distance_km !== undefined ? `${num(m.distance_km, 2)} km (radius ${meta.radius_km} km)` : "Unknown"}</Row>
        <Row label="Weighted candidate score">{num(m.candidate_score, 3)}</Row>
      </dl>
      {meta.far_apart_capped && <p className="notice warn small" data-testid="far-apart-capped">Far apart: the score was capped because the projects are well outside the comparison radius.</p>}
    </div>
  );
}

function Concentration({ m, meta }) {
  return (
    <div className="dm" data-testid="math-concentration">
      <dl className="dm-list">
        <Row label="HHI">{num(m.hhi, 3)} (normalised {num(m.hhi_normalised, 3)})</Row>
        <Row label="Contractor value share">{pct(m.contractor_value_share)}</Row>
        <Row label="Contractor project share">{pct(m.contractor_project_share)}</Row>
        <Row label="Cohort">{humanize(String(meta.cohort_level || "").replace(/_/g, " "))} · {m.cohort_projects} projects · {m.contractors_in_cohort} contractors</Row>
        <Row label="Period">{meta.period || "—"}</Row>
      </dl>
    </div>
  );
}

function Math_({ d }) {
  const m = d.raw_metric || {};
  const meta = d.calculation_metadata || {};
  switch (d.detector_type) {
    case "COST_OUTLIER": return <CostOutlier m={m} meta={meta} />;
    case "PAYMENT_PROGRESS_GAP": return <PaymentProgress m={m} meta={meta} confidence={d.confidence} />;
    case "DUPLICATE_SCOPE": return <DuplicateScope m={m} meta={meta} />;
    case "CONTRACTOR_CONCENTRATION": return <Concentration m={m} meta={meta} />;
    default: return null;
  }
}

function DetectorCardImpl({ d, weight }) {
  const [open, setOpen] = useState(false);
  const formula = FORMULAS[d.detector_type];
  const caveats = d.calculation_metadata?.caveats || [];
  return (
    <div className={`detector${d.available ? "" : " unavailable"}`} data-testid={`detector-${d.detector_type}`}>
      <div className="detector-head">
        <strong>{detectorLabel(d.detector_type)}</strong>
        <span className="muted small">{weight != null ? `weight ${weight}% · ` : ""}v{d.detector_version}</span>
      </div>
      <div className="detector-score">
        <ScoreBar value={d.normalised_score} />
        {d.available ? <Badge tone={BAND_TONE[d.severity]}>{humanize(d.severity)}</Badge> : <Badge tone="muted">Unavailable — not zero risk</Badge>}
        {d.available && <span className="small muted">confidence {String(d.confidence).toLowerCase()}</span>}
      </div>
      <p className="small">{d.reason}</p>
      {d.available && <Math_ d={d} />}
      {caveats.length > 0 && <ul className="caveats small">{caveats.map((c, i) => <li key={`${i}-${c}`}>{c}</li>)}</ul>}
      {formula && (
        <div className="how">
          <button type="button" className="btn btn-ghost btn-sm" aria-expanded={open} onClick={() => setOpen((o) => !o)} data-testid={`how-${d.detector_type}`}>
            {open ? "Hide" : "How this is calculated"}
          </button>
          {open && <ul className="small how-list">{formula.map((f, i) => <li key={`${i}-${f}`}>{f}</li>)}</ul>}
        </div>
      )}
      {d.evidence_refs?.length > 0 && (
        <div className="mono small muted refs">Evidence: {d.evidence_refs.slice(0, 6).join(", ")}{d.evidence_refs.length > 6 ? ` +${d.evidence_refs.length - 6}` : ""}</div>
      )}
    </div>
  );
}

export const DetectorCard = memo(DetectorCardImpl);

export const ScoreBar = memo(ScoreBarImpl);
export default memo(DetectorCardImpl);
