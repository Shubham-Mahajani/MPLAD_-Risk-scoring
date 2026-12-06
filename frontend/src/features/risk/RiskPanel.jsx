import { Tag, formatDateTime, humanize } from "../../shared/ui";

export const BAND_TONE = { CRITICAL: "crit", HIGH: "high", MEDIUM: "warn", LOW: "ok", NOT_ASSESSED: "muted" };
const DETECTOR_LABEL = {
  COST_OUTLIER: "Cost outlier", PAYMENT_PROGRESS_GAP: "Payment vs physical progress",
  DUPLICATE_SCOPE: "Duplicate scope", CONTRACTOR_CONCENTRATION: "Contractor concentration",
};
export const detectorLabel = (t) => DETECTOR_LABEL[t] || humanize(t);

export function ScoreBar({ value }) {
  if (value === null || value === undefined) return <span className="muted small">Unavailable</span>;
  const v = Number(value);
  return (
    <span className="scorewrap" title={`${v} / 100`}>
      <span className="scorebar"><span className="scorebar-fill" style={{ width: `${v}%` }} /></span>
      <span className="num small">{v.toFixed(1)}</span>
    </span>
  );
}

export function DetectorCard({ d, weight }) {
  return (
    <div className={`detector${d.available ? "" : " unavailable"}`} data-testid={`detector-${d.detector_type}`}>
      <div className="detector-head">
        <strong>{detectorLabel(d.detector_type)}</strong>
        <span className="muted small">{weight != null ? `weight ${weight}% · ` : ""}v{d.detector_version}</span>
      </div>
      <div className="detector-score">
        <ScoreBar value={d.normalised_score} />
        {d.available ? <Tag tone={BAND_TONE[d.severity]}>{humanize(d.severity)}</Tag> : <Tag tone="muted">Not available — not scored as zero</Tag>}
        {d.available && <span className="small muted">confidence {d.confidence.toLowerCase()}</span>}
      </div>
      <p className="small">{d.reason}</p>
      {d.calculation_metadata?.caveats?.length > 0 && (
        <ul className="caveats small">{d.calculation_metadata.caveats.map((c) => <li key={c}>{c}</li>)}</ul>
      )}
      {d.evidence_refs?.length > 0 && (
        <div className="mono small muted refs">Evidence: {d.evidence_refs.slice(0, 6).join(", ")}{d.evidence_refs.length > 6 ? ` +${d.evidence_refs.length - 6}` : ""}</div>
      )}
    </div>
  );
}

export function AssessmentSummary({ a }) {
  return (
    <div className="assessment-summary" data-testid="assessment-summary">
      <div><p className="kicker">Composite score</p><div className="big num" data-testid="assessment-score">{a.overall_risk_score ?? "—"}</div></div>
      <div><p className="kicker">Review priority</p><Tag tone={BAND_TONE[a.risk_band]} testId="assessment-band">{humanize(a.risk_band)}</Tag><div className="small">{a.review_priority}</div></div>
      <div><p className="kicker">Detector coverage</p><div className="num" data-testid="assessment-coverage">{Math.round(Number(a.coverage_score) * 100)}%</div></div>
      <div><p className="kicker">Data completeness</p><div className="num" data-testid="assessment-completeness">{Math.round(a.data_completeness.score * 100)}%</div></div>
      <div><p className="kicker">Config</p><div className="mono small">{a.scoring_config_version} · run {a.assessment_version}</div><div className="small muted">{formatDateTime(a.assessed_at)}</div></div>
    </div>
  );
}

export default function RiskPanel({ a, project }) {
  if (!a) return <p className="muted small" data-testid="risk-panel-empty">No risk assessment has been run for this project yet.</p>;
  const weights = a.scoring_config?.weights || {};
  return (
    <div className="panel" data-testid="risk-panel">
      <p className="notice">Scores indicate review priority only. They are not probabilities and do not establish wrongdoing. Benchmarks and data here are synthetic.</p>
      {project?.record_status === "WITHDRAWN" && <div className="error-note" data-testid="historical-assessment-note">Historical assessment: this project is withdrawn and excluded from the review queue and from new analysis runs.</div>}
      {project && project.record_status !== "WITHDRAWN" && new Date(project.updated_at) > new Date(a.assessed_at) && <p className="notice" data-testid="stale-assessment-note">Project data changed after this assessment ({a.scoring_config_version}); re-run analysis for current scores.</p>}
      <AssessmentSummary a={a} />
      {a.status === "INSUFFICIENT_DATA" && <div className="error-note" data-testid="insufficient-data-note">Insufficient data: detector coverage is below the configured minimum, so no review band is assigned.</div>}
      <div className="detector-grid">{a.detectors.map((d) => <DetectorCard key={d.detector_type} d={d} weight={weights[d.detector_type]} />)}</div>
      {a.data_completeness.missing.length > 0 && <p className="small muted" data-testid="completeness-missing">Missing data: {a.data_completeness.missing.map(humanize).join(", ")}.</p>}
      <p className="mono small muted hash">Input snapshot SHA-256 {a.input_snapshot_hash}</p>
    </div>
  );
}
