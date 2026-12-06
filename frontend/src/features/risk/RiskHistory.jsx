import { Fragment, useState } from "react";
import { useFetch } from "../../shared/hooks";
import { DataTable, Empty, ErrorNote, RiskBadge, Skeleton, formatDateTime } from "../../shared/ui";
import { detectorLabel } from "./DetectorCard";
import "./panel.css";

const pct = (v) => `${Math.round(Number(v) * 100)}%`;

function scoreOf(a, type) {
  const d = (a.detectors || []).find((x) => x.detector_type === type);
  if (!d) return undefined;
  return d.available ? d.normalised_score : null;
}

function Deltas({ a, prev }) {
  const types = Array.from(new Set([...(a.detectors || []), ...((prev && prev.detectors) || [])].map((d) => d.detector_type))).sort();
  return (
    <ul className="rh-compare small" data-testid="history-deltas">
      {types.map((t) => {
        const cur = scoreOf(a, t);
        const old = prev ? scoreOf(prev, t) : undefined;
        const fmt = (v) => (v === null || v === undefined ? "unavailable" : Number(v).toFixed(1));
        let delta = null;
        if (prev && cur !== null && cur !== undefined && old !== null && old !== undefined) {
          const dv = cur - old;
          delta = <span className={dv > 0 ? "rh-delta-up" : dv < 0 ? "rh-delta-down" : "muted"}>{dv > 0 ? "+" : ""}{dv.toFixed(1)}</span>;
        }
        return (
          <li key={t}>
            <strong>{detectorLabel(t)}</strong>: {fmt(cur)}
            {prev ? <> (previous {fmt(old)}{delta ? <>, change {delta}</> : ", change not comparable"})</> : <span className="muted"> (first assessment, no earlier version to compare)</span>}
          </li>
        );
      })}
    </ul>
  );
}

export default function RiskHistory({ projectId }) {
  const [open, setOpen] = useState(null);
  const { data, error, reload: load } = useFetch(`/projects/${projectId}/risk-assessments`, { page_size: 50 });
  const items = data;

  if (error) {
    if (error.status === 403) return <p className="notice" data-testid="history-forbidden">You do not have permission to view assessment history for this project.</p>;
    return (
      <div data-testid="history-error">
        <ErrorNote error={error} />
        <button type="button" className="btn btn-ghost btn-sm" onClick={load}>Retry</button>
      </div>
    );
  }
  if (!items) return <Skeleton lines={4} testId="history-loading" />;
  if (items.length === 0) return <Empty title="No earlier assessments" testId="history-empty">This project has not been assessed yet.</Empty>;

  const sorted = [...items].sort((x, y) => y.assessment_version - x.assessment_version);
  return (
    <section data-testid="risk-history" aria-label="Risk assessment history">
      <p className="kicker">Assessment history (newest first)</p>
      <DataTable caption="Risk assessment history" compact>
        <thead>
          <tr><th>Version</th><th>Band</th><th className="right">Score</th><th className="right">Coverage</th><th>Config</th><th>Assessed</th><th>By</th><th><span className="sr-only">Details</span></th></tr>
        </thead>
        <tbody>
          {sorted.map((a, i) => {
            const prev = sorted[i + 1];
            const isOpen = open === a.id;
            return (
              <Fragment key={a.id}>
                <tr data-testid={`history-row-${a.assessment_version}`}>
                  <td className="num">v{a.assessment_version}{a.is_latest ? <span className="muted small"> (latest)</span> : null}</td>
                  <td><RiskBadge band={a.risk_band} /></td>
                  <td className="right num">{a.overall_risk_score ?? "—"}</td>
                  <td className="right num">{pct(a.coverage_score)}</td>
                  <td className="mono small">{a.scoring_config_version}</td>
                  <td className="small">{formatDateTime(a.assessed_at)}</td>
                  <td className="mono small" title={a.assessed_by}>{a.assessed_by ? String(a.assessed_by).slice(0, 8) : "—"}</td>
                  <td>
                    <button type="button" className="btn btn-ghost btn-sm" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : a.id)} data-testid={`history-toggle-${a.assessment_version}`}>
                      {isOpen ? "Hide" : "Compare"}
                    </button>
                  </td>
                </tr>
                {isOpen && <tr className="expand"><td colSpan={8}><Deltas a={a} prev={prev} /></td></tr>}
              </Fragment>
            );
          })}
        </tbody>
      </DataTable>
    </section>
  );
}
