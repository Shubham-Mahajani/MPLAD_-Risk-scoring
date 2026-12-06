import { useMemo, useState } from "react";
import { humanize } from "../../shared/ui";

const SEVERITIES = ["ERROR", "WARNING", "INFO"];

export default function IssuesTable({ issues, truncated }) {
  const [severity, setSeverity] = useState("ERROR");
  const [sheet, setSheet] = useState("");
  const counts = useMemo(() => Object.fromEntries(SEVERITIES.map((s) => [s, issues.filter((i) => i.severity === s).length])), [issues]);
  const sheets = useMemo(() => [...new Set(issues.map((i) => i.sheet).filter(Boolean))], [issues]);
  const shown = issues.filter((i) => (!severity || i.severity === severity) && (!sheet || i.sheet === sheet));

  return (
    <div className="issues" data-testid="issues-panel">
      <div className="issues-head">
        <h3 className="section-title">Validation messages</h3>
        <div className="seg" role="tablist">
          {SEVERITIES.map((s) => (
            <button key={s} className={`seg-btn sev-${s.toLowerCase()}${severity === s ? " on" : ""}`} onClick={() => setSeverity(s)} data-testid={`issues-filter-${s.toLowerCase()}`}>
              {humanize(s)} <span className="num">{counts[s]}</span>
            </button>
          ))}
          <button className={`seg-btn${severity === "" ? " on" : ""}`} onClick={() => setSeverity("")} data-testid="issues-filter-all">All</button>
        </div>
        <select value={sheet} onChange={(e) => setSheet(e.target.value)} data-testid="issues-sheet-filter">
          <option value="">All sheets</option>
          {sheets.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
        </select>
      </div>
      {shown.length === 0 ? <p className="muted small" data-testid="issues-empty">No messages for this filter.</p> : (
        <div className="table-wrap tall">
          <table className="table compact" data-testid="issues-table">
            <thead><tr><th>Severity</th><th>Sheet</th><th className="right">Row</th><th>Column</th><th>Code</th><th>Message</th></tr></thead>
            <tbody>
              {shown.slice(0, 500).map((i, idx) => (
                <tr key={idx}>
                  <td><span className={`sev-dot sev-${i.severity.toLowerCase()}`} />{humanize(i.severity)}</td>
                  <td>{i.sheet ? humanize(i.sheet) : "File"}</td>
                  <td className="right num">{i.row ?? "—"}</td>
                  <td className="mono small">{i.column || "—"}</td>
                  <td className="mono small">{i.code}</td>
                  <td>{i.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(truncated || shown.length > 500) && <p className="muted small">Showing the first messages only.</p>}
    </div>
  );
}
