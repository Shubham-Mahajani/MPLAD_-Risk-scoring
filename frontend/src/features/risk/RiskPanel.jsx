import { useState } from "react";
import { Badge, RiskBadge, formatDateTime, humanize } from "../../shared/ui";
import { formatINRFull } from "../../shared/format";
import DetectorCard, { BAND_TONE, ScoreBar, detectorLabel } from "./DetectorCard";
import RiskHistory from "./RiskHistory";
import ScoreBreakdown from "./ScoreBreakdown";
import CoveragePips from "./CoveragePips";
import PrintBrief from "./PrintBrief";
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
        <p className="kicker">Review priority score</p>
        <div className="rp-score num" data-testid="assessment-score">{hasScore ? a.overall_risk_score : "—"}<span className="muted small"> / 100</span></div>
        {partial && <div className="small" data-testid="assessment-partial"><Badge tone="warn">Partial (below min coverage)</Badge></div>}
        {!hasScore && <div className="small muted" data-testid="assessment-no-score">No score: not enough detector coverage. This is not zero risk.</div>}
        <div style={{ marginTop: "var(--sp-2)" }}>
          <RiskBadge band={a.risk_band} testId="assessment-band" />
          <div className="small">{a.review_priority}</div>
        </div>
      </div>
      <div className="rp-cov">
        <p className="kicker">Coverage and data completeness</p>
        <div data-testid="assessment-coverage" className="sr-only">{pct100(coverage)}%</div>
        <div data-testid="assessment-completeness" className="sr-only">{pct100(a.data_completeness?.score ?? 0)}%</div>
        <CoveragePips detectors={a.detectors} coverage={coverage} completeness={a.data_completeness?.score ?? 0} minCoverage={minCov} partial={partial} />
      </div>
    </div>
  );
}

/** One plain-language sentence: this project vs its peers. Templated from the detector payloads; explicit when data is missing. */
export function peerSummary(a) {
  const dets = a?.detectors || [];
  const cost = dets.find((d) => d.detector_type === "COST_OUTLIER");
  const pay = dets.find((d) => d.detector_type === "PAYMENT_PROGRESS_GAP");
  let c;
  const m = cost?.raw_metric || {};
  if (!cost || !cost.available) c = "Unit-cost comparison is unavailable (too few comparable projects or missing quantity or amount), which is not zero risk";
  else if (m.peer_median > 0 && m.unit_cost > 0) {
    const r = m.unit_cost / m.peer_median;
    c = `Unit cost is ${r.toFixed(1)}× the ${m.tier === 3 ? "state" : "district"} peer median`;
  } else if (m.ratio > 0) c = `Unit cost is ${Number(m.ratio).toFixed(1)}× the reference rate (synthetic benchmark)`;
  else c = "Unit-cost comparison is unavailable";
  let p;
  const pm = pay?.raw_metric || {};
  if (!pay || !pay.available) p = "the payment against progress comparison is unavailable because no progress is reported";
  else {
    const pts = Math.round(Number(pm.gap) * 100);
    const basis = pay.calculation_metadata?.progress_used === "VERIFIED" ? "verified" : "reported";
    p = pts > 10 ? `payments are ${pts} points ahead of ${basis} progress` : `payments are in line with ${basis} progress`;
  }
  return `${c}; ${p}.`;
}

function Meta({ a }) {
  return (
    <div className="rp-meta small">
      <span>Config <span className="mono">{a.scoring_config_version}</span></span>
      <span>Run <span className="mono">#{a.assessment_version}</span></span>
      <span>Assessed {formatDateTime(a.assessed_at)}</span>
      <SnapshotHash hash={a.input_snapshot_hash} />
    </div>
  );
}

function Facts({ project }) {
  const sanc = Number(project.sanctioned_amount), qty = Number(project.quantity);
  const unit = project.sanctioned_amount != null && Number.isFinite(sanc) && Number.isFinite(qty) && qty > 0 ? sanc / qty : null;
  const paid = project.payments ? project.payments.filter((p) => p.record_status !== "WITHDRAWN").reduce((t, p) => t + (Number(p.amount) || 0), 0) : null;
  const prog = project.progress_updates?.length ? project.progress_updates[project.progress_updates.length - 1] : null;
  const items = [
    ["Sanctioned amount", project.sanctioned_amount != null ? formatINRFull(project.sanctioned_amount) : "Not available"],
    ["Quantity", project.quantity ? `${project.quantity} ${project.unit_of_measure || ""}` : "Not available"],
    ["Unit cost (derived)", unit != null ? formatINRFull(unit) : "Not available"],
    ["Payments recorded", paid == null ? "Not available" : formatINRFull(paid)],
    ["Latest reported progress", prog ? `${Number(prog.reported_physical_progress)}% (${String(prog.verification_status || "").toLowerCase()})` : "Not reported"],
  ];
  return (
    <section className="rp-facts" data-testid="risk-facts" aria-label="Facts used as inputs">
      <p className="kicker">Facts the checks use</p>
      <dl className="rp-facts-grid">
        {items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="num">{v}</dd></div>)}
      </dl>
    </section>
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
      <div className="rp-toolbar">
        <p className="rp-peers" data-testid="peer-summary"><span className="kicker">This project vs peers</span>{peerSummary(a)}</p>
        <PrintBrief a={a} project={project} />
      </div>
      <p className="notice">Scores indicate review priority only. They are risk signals and potential anomalies requiring verification; they are not probabilities and do not establish wrongdoing. Benchmarks and data here are synthetic.</p>
      {project?.record_status === "WITHDRAWN" && <div className="error-note" data-testid="historical-assessment-note">Historical assessment: this project is withdrawn and excluded from the review queue and from new analysis runs.</div>}
      {project && project.record_status !== "WITHDRAWN" && new Date(project.updated_at) > new Date(a.assessed_at) && <p className="notice" data-testid="stale-assessment-note">Project data changed after this assessment ({a.scoring_config_version}); re-run analysis for current scores.</p>}
      {project && <Facts project={project} />}
      <Meta a={a} />
      <AssessmentSummary a={a} />
      {a.status === "INSUFFICIENT_DATA" && <div className="error-note" data-testid="insufficient-data-note">Insufficient data: detector coverage is below the configured minimum, so no review band is assigned.</div>}
      <ScoreBreakdown a={a} />
      {signals.length > 0 ? (
        <div data-testid="triggered-signals">
          <p className="kicker">Triggered risk signals</p>
          <div className="rp-signals">{signals.map((s, i) => <Badge key={`${i}-${s}`} tone="warn">{detectorLabel(s)}</Badge>)}</div>
        </div>
      ) : <p className="small muted" data-testid="no-triggered-signals">No detector signal above the review threshold.</p>}
      <p className="kicker">Check by check</p>
      <div className="detector-grid">{(a.detectors || []).map((d) => <DetectorCard key={d.detector_type} d={d} weight={weights[d.detector_type]} />)}</div>
      {limitations.length > 0 && (
        <div data-testid="limitations">
          <p className="kicker">Limitations</p>
          <ul className="rp-list small">{limitations.map((l, i) => <li key={`${i}-${l}`}>{l}</li>)}</ul>
        </div>
      )}
      {missing.length > 0 && <p className="small muted" data-testid="completeness-missing">Missing data: {missing.map(humanize).join(", ")}.</p>}
      <details className="rp-disclose" data-testid="does-not-show">
        <summary>What this does not show</summary>
        <ul className="rp-list small">
          <li>It does not show wrongdoing, intent or a probability of fraud. A high score only means the record deserves earlier human review.</li>
          <li>It cannot see site conditions, staged or advance payments, reporting lag or scope differences that are not in the data.</li>
          <li>Missing data is left out and lowers coverage; it is never counted as zero risk.</li>
          <li>Benchmarks and peer groups here are synthetic and are not official rates.</li>
        </ul>
      </details>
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
