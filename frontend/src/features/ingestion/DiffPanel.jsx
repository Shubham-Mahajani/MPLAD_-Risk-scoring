import { useState } from "react";
import { Card, humanize } from "../../shared/ui";
import { useLang } from "../../app/lang";
import "./ingestion.css";

const SHEETS = ["projects", "payments", "progress", "documents"];
const SHEET_KEYS = { projects: "ingSheetProjects", payments: "ingSheetPayments", progress: "ingSheetProgress", documents: "ingSheetDocuments" };
const CAT_KEYS = [
  ["new", "diffCatNew", "diffCatNewHint"],
  ["updated", "diffCatUpdated", "diffCatUpdatedHint"],
  ["unchanged", "diffCatUnchanged", "diffCatUnchangedHint"],
  ["conflicting", "diffCatConflicting", "diffCatConflictingHint"],
  ["removed", "diffCatRemoved", "diffCatRemovedHint"],
];

function Entries({ cat, items, t }) {
  if (!items?.length) return <p className="muted small">{t("diffNone")}</p>;
  return (
    <ul className="diff-list" data-testid={`diff-list-${cat}`}>
      {items.map((e) => (
        <li key={`${cat}-${e.source_id}`}>
          <span className="mono small">{e.source_id}</span>
          {e.title && <span className="small"> — {e.title}</span>}
          {e.project_source_id && <span className="muted small">{t("diffProjectRef", { id: e.project_source_id })}</span>}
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
  const { t } = useLang();
  return (
    <div className="table-wrap">
      <table className="table compact" data-testid="diff-counts-table">
        <caption className="sr-only">{t("diffCountsCaption")}</caption>
        <thead><tr><th>{t("diffColSheet")}</th>{CAT_KEYS.map(([k, lbl]) => <th key={k} className="right">{t(lbl)}</th>)}</tr></thead>
        <tbody>
          {SHEETS.map((s) => (
            <tr key={s} data-testid={`diff-row-${s}`}>
              <td>{SHEET_KEYS[s] ? t(SHEET_KEYS[s]) : humanize(s)}</td>
              {CAT_KEYS.map(([k]) => <td key={k} className={`right num diff-${k}`}>{counts?.[s]?.[k] ?? 0}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function DiffPanel({ batch, options, setOptions, confirmed }) {
  const { t } = useLang();
  const counts = batch.summary.diff;
  const [open, setOpen] = useState(null);
  if (!counts) return null;
  const total = (k) => SHEETS.reduce((n, s) => n + (counts[s]?.[k] || 0), 0);
  const updates = total("updated");
  const removed = total("removed");
  return (
    <Card title={t("diffTitle")} subtitle={t("diffSubtitle")} testId="diff-panel">
      <div className="diff-cats" role="group" aria-label={t("diffCategoriesAria")}>
        {CAT_KEYS.map(([k, lbl, hint]) => (
          <button key={k} type="button" aria-pressed={open === k} className={`diff-cat${open === k ? " on" : ""}`} onClick={() => setOpen(open === k ? null : k)} data-testid={`diff-tab-${k}`}>
            <span className={`n num diff-${k}`}>{total(k)}</span>
            <span className="l"><strong>{t(lbl)}</strong><br />{t(hint)}</span>
          </button>
        ))}
      </div>
      <DiffCounts counts={counts} />
      {open && batch.diff && (
        <div className="diff-detail" data-testid="diff-detail" aria-live="polite">
          {SHEETS.map((s) => (batch.diff[s]?.[open]?.length ? (
            <div key={s}><p className="kicker">{SHEET_KEYS[s] ? t(SHEET_KEYS[s]) : humanize(s)}</p><Entries cat={open} items={batch.diff[s][open]} t={t} /></div>
          ) : null))}
        </div>
      )}
      {!confirmed && (updates > 0 || removed > 0) && (
        <div className="diff-options" data-testid="diff-options">
          <p className="small"><strong>{t("diffChooseLead")}</strong> {t("diffChooseBody")}</p>
          {updates > 0 && (
            <label className="diff-opt">
              <input type="checkbox" checked={options.apply_updates} onChange={(e) => setOptions({ ...options, apply_updates: e.target.checked })} data-testid="apply-updates-checkbox" />
              <span>{t("diffApplyUpdates", { n: updates, unit: t(updates > 1 ? "diffUpdatePlural" : "diffUpdateSingle") })}</span>
            </label>
          )}
          {removed > 0 && (
            <label className="diff-opt warn">
              <input type="checkbox" checked={options.withdraw_missing} onChange={(e) => setOptions({ ...options, withdraw_missing: e.target.checked })} data-testid="withdraw-missing-checkbox" />
              <span>{t("diffWithdrawMissing", { n: removed, recUnit: t(removed > 1 ? "ingRecPlural" : "ingRecSingle") })}</span>
            </label>
          )}
          <p className="muted small">{t("diffConflictNote")}</p>
        </div>
      )}
    </Card>
  );
}
