import { useState } from "react";
import { humanize } from "../../shared/ui";

const SHEETS = ["projects", "payments", "progress", "documents"];
const CATS = [
  ["new", "New"], ["updated", "Updated"], ["unchanged", "Unchanged"], ["conflicting", "Conflicting"], ["removed", "Potentially removed"],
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
    <section className="section" data-testid="diff-panel">
      <h3 className="section-title">Changes compared with existing records</h3>
      <DiffCounts counts={counts} />
      <div className="seg diff-tabs">
        {CATS.map(([k, l]) => (
          <button key={k} className={`seg-btn${open === k ? " on" : ""}`} onClick={() => setOpen(open === k ? null : k)} data-testid={`diff-tab-${k}`}>
            {l} <span className="num">{total(k)}</span>
          </button>
        ))}
      </div>
      {open && batch.diff && (
        <div className="diff-detail" data-testid="diff-detail">
          {SHEETS.map((s) => (batch.diff[s]?.[open]?.length ? (
            <div key={s}><p className="kicker">{humanize(s)}</p><Entries cat={open} items={batch.diff[s][open]} /></div>
          ) : null))}
        </div>
      )}
      {!confirmed && (updates > 0 || removed > 0) && (
        <div className="diff-options" data-testid="diff-options">
          {updates > 0 && (
            <label className="check">
              <input type="checkbox" checked={options.apply_updates} onChange={(e) => setOptions({ ...options, apply_updates: e.target.checked })} data-testid="apply-updates-checkbox" />
              Apply {updates} update{updates > 1 ? "s" : ""} to existing records. Previous values are kept as a version and each change is audited.
            </label>
          )}
          {removed > 0 && (
            <label className="check warn">
              <input type="checkbox" checked={options.withdraw_missing} onChange={(e) => setOptions({ ...options, withdraw_missing: e.target.checked })} data-testid="withdraw-missing-checkbox" />
              Mark {removed} record{removed > 1 ? "s" : ""} missing from this workbook as withdrawn. Nothing is deleted; history is kept.
            </label>
          )}
          <p className="muted small">Conflicting rows are never applied. Unticked options leave existing records unchanged.</p>
        </div>
      )}
    </section>
  );
}
