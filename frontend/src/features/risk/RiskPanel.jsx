import { useState } from "react";
import { Badge, ProgressBar, RiskBadge, formatDateTime, humanize } from "../../shared/ui";
import DetectorCard, { BAND_TONE, ScoreBar, detectorLabel } from "./DetectorCard";
import RiskHistory from "./RiskHistory";
import "./panel.css";

// Re-exported for RiskQueuePage and other consumers.
export { BAND_TONE, DetectorCard, ScoreBar, detectorLabel };

const pct100 = (v) => Math.round(Number(v) * 100);

function SnapshotHash({ hash }) {
  const [copied, setCopied] = useState(false);
  if (!hash) return null;
  const copy = async () => {
    try { await navigator.clipboard.writeText(hash); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* clipboard unavailable */ }
  };
  return (
    <span className="rp-hash" data-testid="snapshot-hash">
      <span className="mono small muted" title={hash}>SHA-256 {hash.slice(0, 12)}…{hash.slice(-6)}</span>
      <button type="button" className="btn btn-ghost btn-sm" onClick={copy} aria-label="Copy input snapshot hash" data-testid="copy-snapshot-hash">{copied ? "Copied" : "Copy"}</button>
      <span className="sr-only" aria-live="polite">{copied ? "Hash copied to clipboard" : ""}</span>
    </span>
  );
}

export function AssessmentSummary({ a }) {
  const minCov = a.scoring_config?.min_coverage;
  const coverage = Number(a.coverage_score);
  const hasScore = a.overall_risk_score !== null && a.overall_risk_score !== undefined;
  const partial = hasScore && minCov != null && coverage < Number(minCov);
  return (
    <div className="rp-head assessment-summary" data-testid="assessment-summary">
      <div>
        <p className="kicker">Review-priority score</p>
        <div className="rp-score num" data-testid="assessment-score">{hasScore ? a.overall_risk_score : "—"}<span className="muted small"> / 100</span></div>
        {partial && <div className="small" data-testid="assessment-partial"><Badge tone="warn">Partial (below min coverage)</Badge></div>}
        {!hasScore && <div className="small muted" data-testid="assessment-no-score">No score: not enough detector coverage. This is not zero risk.</div>}
        <div style={{ marginTop: "var(--sp-2)" }}>
          <RiskBadge band={a.risk_band} testId="assessment-band" />
          <div className="small">{a.review_priority}</div>
        </div>
      </div>
      <div>
        <p className="kicker">Detector coverage</p>
        <div data-testid="assessment-coverage" className="sr-only">{pct100(coverage)}%</div>
        <ProgressBar value={pct100(coverage)} label="Detectors that could be scored" tone={partial ? "warn" : "accent"} />
        <p className="small muted">{minCov != null ? `Minimum for a band: ${pct100(minCov)}%.` : ""}</p>
      </div>
      <div>
        <p className="kicker">Data completeness</p>
        <div data-testid="assessment-completeness" className="sr-only">{pct100(a.data_completeness?.score ?? 0)}%</div>
        <ProgressBar value={pct100(a.data_completeness?.score ?? 0)} label="Required project fields present" tone="info" />
        <p className="small muted">Separate from coverage.</p>
      </div>
    </div>
  );
}

export default function RiskPanel({ a, project }) {
  const [showHistory, setShowHistory] = useState(false);
  if (!a) return <p className="muted small" data-testid="risk-panel-empty">No risk assessment has been run for this project yet.</p>;
  const weights = a.scoring_config?.weights || {};
  const signals = a.triggered_signals || [];
  const limitations = a.limitations || [];
  const missing = a.data_completeness?.missing || [];
  const projectId = project?.id || a.project_id;
  return (
    <div className="panel" data-testid="risk-panel">
      <p className="notice">Scores indicate review priority only. They are risk signals and potential anomalies requiring verification; they are not probabilities and do not establish wrongdoing. Benchmarks and data here are synthetic.</p>
      {project?.record_status === "WITHDRAWN" && <div className="error-note" data-testid="historical-assessment-note">Historical assessment: this project is withdrawn and excluded from the review queue and from new analysis runs.</div>}
      {project && project.record_status !== "WITHDRAWN" && new Date(project.updated_at) > new Date(a.assessed_at) && <p className="notice" data-testid="stale-assessment-note">Project data changed after this assessment ({a.scoring_config_version}); re-run analysis for current scores.</p>}
      <AssessmentSummary a={a} />
      {a.status === "INSUFFICIENT_DATA" && <div className="error-note" data-testid="insufficient-data-note">Insufficient data: detector coverage is below the configured minimum, so no review band is assigned.</div>}
      <div className="rp-meta small">
        <span>Config <span className="mono">{a.scoring_config_version}</span></span>
        <span>Run <span className="mono">#{a.assessment_version}</span></span>
        <span>Assessed {formatDateTime(a.assessed_at)}</span>
        <SnapshotHash hash={a.input_snapshot_hash} />
      </div>
      {signals.length > 0 ? (
        <div data-testid="triggered-signals">
          <p className="kicker">Triggered risk signals</p>
          <div className="rp-signals">{signals.map((s, i) => <Badge key={`${i}-${s}`} tone="warn">{detectorLabel(s)}</Badge>)}</div>
        </div>
      ) : <p className="small muted" data-testid="no-triggered-signals">No detector signal above the review threshold.</p>}
      <div className="detector-grid">{(a.detectors || []).map((d) => <DetectorCard key={d.detector_type} d={d} weight={weights[d.detector_type]} />)}</div>
      {limitations.length > 0 && (
        <div data-testid="limitations">
          <p className="kicker">Limitations</p>
          <ul className="rp-list small">{limitations.map((l, i) => <li key={`${i}-${l}`}>{l}</li>)}</ul>
        </div>
      )}
      {missing.length > 0 && <p className="small muted" data-testid="completeness-missing">Missing data: {missing.map(humanize).join(", ")}.</p>}
      {projectId && (
        <div>
          <button type="button" className="btn btn-ghost btn-sm" aria-expanded={showHistory} onClick={() => setShowHistory((s) => !s)} data-testid="toggle-risk-history">
            {showHistory ? "Hide assessment history" : "Show assessment history"}
          </button>
          {showHistory && <RiskHistory projectId={projectId} />}
        </div>
      )}
    </div>
  );
}
