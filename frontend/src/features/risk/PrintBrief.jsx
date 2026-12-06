import { createPortal } from "react-dom";
import { Printer } from "lucide-react";
import { useFetch } from "../../shared/hooks";
import { describeDetector } from "../../shared/riskUtils";
import { formatDateTime, humanize } from "../../shared/ui";
import { formatINRFull, formatScore } from "../../shared/format";
import { DETECTORS } from "../../shared/constants";
import { explainSentence } from "./ScoreBreakdown";
import "./print.css";

const pct = (v) => (v == null ? "-" : `${Math.round(Number(v) * 100)}%`);

/**
 * "Print case brief" button + a hidden .print-only block (portalled to <body>) that print.css reveals while hiding the app.
 * Props: a (latest assessment), project. Fetches assessment history itself (cached) for the history list.
 */
export default function PrintBrief({ a, project }) {
  const projectId = project?.id || a?.project_id;
  const { data: history, error } = useFetch(projectId ? `/projects/${projectId}/risk-assessments` : null, { page_size: 50 }, { enabled: !!projectId });
  if (!a) return null;
  const hist = history ? [...history].sort((x, y) => y.assessment_version - x.assessment_version) : [];
  const weights = a.scoring_config?.weights || {};
  const paid = (project?.payments || []).filter((p) => p.record_status !== "WITHDRAWN").reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const hasScore = a.overall_risk_score != null;

  const brief = (
    <div className="print-only" data-testid="print-brief" lang="en">
      <p className="pb-banner"><strong>SYNTHETIC DATA</strong> — prototype, not an official system. Nothing in this brief is a finding about any real person, project or contractor.</p>
      <h1 className="pb-title">Case brief: risk signals for review</h1>
      <h2 className="pb-h2">{project?.title || "Project"}</h2>
      <table className="pb-kv">
        <tbody>
          <tr><th>Project ID</th><td>{project?.source_project_id || projectId || "-"}</td><th>District</th><td>{project?.district?.name || project?.district_name || "-"}</td></tr>
          <tr><th>Status</th><td>{humanize(project?.project_status)}</td><th>Printed</th><td>{formatDateTime(new Date().toISOString())}</td></tr>
          <tr><th>Sanctioned amount</th><td>{formatINRFull(project?.sanctioned_amount)}</td><th>Estimated amount</th><td>{formatINRFull(project?.estimated_amount)}</td></tr>
          <tr><th>Payments recorded</th><td>{project?.payments ? formatINRFull(paid) : "-"}</td><th>Quantity</th><td>{project?.quantity ? `${project.quantity} ${project.unit_of_measure || ""}` : "-"}</td></tr>
        </tbody>
      </table>

      <h2 className="pb-h2">Review priority score</h2>
      <p className="pb-score"><span className="pb-score-num">{hasScore ? a.overall_risk_score : "No score"}</span>{hasScore ? " / 100" : ""} · band: {humanize(a.risk_band)} · {a.review_priority}</p>
      <p>Review priority score (0–100) — not a probability of fraud. Risk signals are potential anomalies that require verification by a human reviewer.</p>
      <p>{explainSentence(a)}</p>
      <p>Coverage: {pct(a.coverage_score)} of score weight had usable data · Data completeness: {pct(a.data_completeness?.score)}{a.scoring_config?.min_coverage != null ? ` · Minimum coverage for a band: ${pct(a.scoring_config.min_coverage)}` : ""}.</p>

      <h2 className="pb-h2">Checks and inputs</h2>
      {(a.detectors || []).map((d) => (
        <section key={d.detector_type} className="pb-det">
          <h3 className="pb-h3">{DETECTORS[d.detector_type]?.label || humanize(d.detector_type)} <span className="pb-weak">weight {weights[d.detector_type] ?? "-"}%</span></h3>
          <p>
            {d.available ? <>Score {formatScore(d.normalised_score)} · severity {humanize(d.severity)} · confidence {String(d.confidence).toLowerCase()}</> : <>Unavailable (not zero risk)</>}. {d.reason}
          </p>
          {d.available && (
            <ul className="pb-list">
              {describeDetector(d).map((r) => <li key={r.label}>{r.label}: {r.value}{r.note ? ` (${r.note})` : ""}</li>)}
            </ul>
          )}
          {d.evidence_refs?.length > 0 && <p className="pb-weak">Evidence references: {d.evidence_refs.join(", ")}</p>}
        </section>
      ))}

      <h2 className="pb-h2">Evidence snapshot</h2>
      <p className="pb-mono">Input snapshot SHA-256: {a.input_snapshot_hash || "-"}</p>
      <p>Scoring config {a.scoring_config_version} · run #{a.assessment_version} · assessed {formatDateTime(a.assessed_at)}</p>

      <h2 className="pb-h2">Limitations</h2>
      {(a.limitations || []).length > 0
        ? <ul className="pb-list">{a.limitations.map((l, i) => <li key={`${i}-${l}`}>{l}</li>)}</ul>
        : <p>No limitations were recorded for this assessment.</p>}
      <p>Scores do not account for site conditions, staged or advance payments, reporting lag or scope differences that are not in the data. Benchmarks here are synthetic.</p>

      <h2 className="pb-h2">Assessment history</h2>
      {error ? <p>History not available to this account.</p> : hist.length === 0 ? <p>No earlier assessments.</p> : (
        <table className="pb-grid">
          <thead><tr><th>Run</th><th>Band</th><th>Score</th><th>Coverage</th><th>Config</th><th>Assessed</th></tr></thead>
          <tbody>
            {hist.map((h) => <tr key={h.id}><td>v{h.assessment_version}</td><td>{humanize(h.risk_band)}</td><td>{h.overall_risk_score ?? "-"}</td><td>{pct(h.coverage_score)}</td><td>{h.scoring_config_version}</td><td>{formatDateTime(h.assessed_at)}</td></tr>)}
          </tbody>
        </table>
      )}

      <section className="pb-outcome">
        <h2 className="pb-h2">Human review outcome</h2>
        <p>This tool does not decide. The outcome below is recorded by a human reviewer, not by the system.</p>
        <div className="pb-box"><span>Outcome</span></div>
        <div className="pb-box pb-box-tall"><span>Rationale</span></div>
        <div className="pb-sign"><div className="pb-box"><span>Reviewer name and designation</span></div><div className="pb-box"><span>Date</span></div></div>
      </section>
    </div>
  );

  return (
    <>
      <button type="button" className="btn btn-ghost btn-sm pb-btn" onClick={() => window.print()} data-testid="print-case-brief">
        <Printer size={14} aria-hidden="true" /> Print case brief
      </button>
      {createPortal(brief, document.body)}
    </>
  );
}
