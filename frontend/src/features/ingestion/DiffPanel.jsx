import { useState } from "react";
import { Card, humanize } from "../../shared/ui";
import "./ingestion.css";

const SHEETS = ["projects", "payments", "progress", "documents"];
const CATS = [
  ["new", "New", "Will be added"],
  ["updated", "Updated", "Existing records with changed values"],
  ["unchanged", "Unchanged", "Identical to the register"],
  ["conflicting", "Conflicting", "Never applied; needs manual review"],
  ["removed", "Potentially removed", "In the register but absent from this file"],
];

function Entries({ cat, items }) {
  if (!items?.length) return <p className="muted small">None.</p>;
  return (
    <ul className="diff-list" data-testid={`diff-list-${cat}`}>
      {items.map((e) => (
        <li key={`${cat}-${e.source_id}`}>
          <span className="mono small">{e.source_id}</span>
          {e.title && <span className="small"> — {e.title}</span>}
          {e.project_source_id && <span className="muted small"> (project {e.project_source_id})</span>}
          {e.reason && <div className="small sev-warning">{e.reason}</div>}
          {e.changes?.map((c) => (
            <div className="change small" key={c.field}>
              <span className="mono">{c.field}</span>: <del>{String(c.current ?? "—")}</del> → <ins>{String(c.incoming ?? "—")}</ins>
            </div>
          ))}
        </li>
      ))}
    </ul>
  );
}

export function DiffCounts({ counts }) {
  return (
    <div className="table-wrap">
      <table className="table compact" data-testid="diff-counts-table">
        <caption className="sr-only">Change counts per sheet</caption>
        <thead><tr><th>Sheet</th>{CATS.map(([k, l]) => <th key={k} className="right">{l}</th>)}</tr></thead>
        <tbody>
          {SHEETS.map((s) => (
            <tr key={s} data-testid={`diff-row-${s}`}>
              <td>{humanize(s)}</td>
              {CATS.map(([k]) => <td key={k} className={`right num diff-${k}`}>{counts?.[s]?.[k] ?? 0}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function DiffPanel({ batch, options, setOptions, confirmed }) {
  const counts = batch.summary.diff;
  const [open, setOpen] = useState(null);
  if (!counts) return null;
  const total = (k) => SHEETS.reduce((n, s) => n + (counts[s]?.[k] || 0), 0);
  const updates = total("updated");
  const removed = total("removed");
  return (
    <Card title="Changes compared with existing records" subtitle="Select a category to see the individual records." testId="diff-panel">
      <div className="diff-cats" role="group" aria-label="Change categories">
        {CATS.map(([k, l, hint]) => (
          <button key={k} type="button" aria-pressed={open === k} className={`diff-cat${open === k ? " on" : ""}`} onClick={() => setOpen(open === k ? null : k)} data-testid={`diff-tab-${k}`}>
            <span className={`n num diff-${k}`}>{total(k)}</span>
            <span className="l"><strong>{l}</strong><br />{hint}</span>
          </button>
        ))}
      </div>
      <DiffCounts counts={counts} />
      {open && batch.diff && (
        <div className="diff-detail" data-testid="diff-detail" aria-live="polite">
          {SHEETS.map((s) => (batch.diff[s]?.[open]?.length ? (
            <div key={s}><p className="kicker">{humanize(s)}</p><Entries cat={open} items={batch.diff[s][open]} /></div>
          ) : null))}
        </div>
      )}
      {!confirmed && (updates > 0 || removed > 0) && (
        <div className="diff-options" data-testid="diff-options">
          <p className="small"><strong>Choose what to apply.</strong> New records are always included. These options are off by default.</p>
          {updates > 0 && (
            <label className="diff-opt">
              <input type="checkbox" checked={options.apply_updates} onChange={(e) => setOptions({ ...options, apply_updates: e.target.checked })} data-testid="apply-updates-checkbox" />
              <span>Apply {updates} update{updates > 1 ? "s" : ""} to existing records. Previous values are kept as a version and each change is audited.</span>
            </label>
          )}
          {removed > 0 && (
            <label className="diff-opt warn">
              <input type="checkbox" checked={options.withdraw_missing} onChange={(e) => setOptions({ ...options, withdraw_missing: e.target.checked })} data-testid="withdraw-missing-checkbox" />
              <span>Mark {removed} record{removed > 1 ? "s" : ""} missing from this workbook as withdrawn. Nothing is deleted; history is kept. Please verify the workbook is complete first.</span>
            </label>
          )}
          <p className="muted small">Conflicting rows are never applied. Unticked options leave existing records unchanged.</p>
        </div>
      )}
    </Card>
  );
}
