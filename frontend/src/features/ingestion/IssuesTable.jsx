import { useMemo, useState } from "react";
import { Card, DataTable, FilterBar, Select, humanize } from "../../shared/ui";
import "./ingestion.css";

const SEVERITIES = ["ERROR", "WARNING", "INFO"];

export const ISSUE_CODE_LABELS = {
  AGENCY_DISTRICT_MISMATCH: "Agency not registered in this district",
  BLANK_REQUIRED: "Required value is blank",
  BLANK_VALUE: "Blank value",
  DATE_ORDER: "Dates out of order",
  DUPLICATE_EXISTING: "Already exists in the register",
  DUPLICATE_ID: "Duplicate ID in workbook",
  FORMULA_CELL: "Formula cell ignored",
  IGNORED_COLUMN: "Column ignored",
  IGNORED_SHEET: "Sheet ignored",
  INCOMPLETE_COORDINATES: "Incomplete coordinates",
  INVALID_COORDINATES: "Invalid coordinates",
  INVALID_DATE: "Invalid date",
  INVALID_ENUM: "Value not in allowed list",
  INVALID_NUMBER: "Invalid number",
  MISSING_COLUMN: "Column missing",
  MISSING_SHEET: "Sheet missing",
  NEGATIVE_AMOUNT: "Negative amount",
  NORMALISED: "Value normalised",
  OPTIONAL_OMITTED: "Optional value omitted",
  OUT_OF_RANGE: "Value out of range",
  OUT_OF_SCOPE: "Outside your jurisdiction",
  QUANTITY_WITHOUT_UNIT: "Quantity without a unit",
  REFERENCE_ONLY: "Reference data only",
  REJECTED_REFERENCE: "Refers to a rejected row",
  REUSED_REFERENCE: "Existing record reused",
  UNKNOWN_REFERENCE: "Refers to an unknown record",
  UNSUPPORTED_UNIT: "Unsupported unit",
  FILE_TOO_LARGE: "File too large",
};
export const issueCodeLabel = (c) => ISSUE_CODE_LABELS[c] || humanize((c || "").toLowerCase());

export function SeverityCards({ s }) {
  return (
    <div className="stat-grid ing-summary" data-testid="validation-summary">
      <div className="stat-card" data-testid="summary-errors"><span className="stat-label sev-error">Errors</span><strong className="stat-value num">{s.error_count}</strong><span className="stat-hint muted small">Rows with errors are rejected</span></div>
      <div className="stat-card" data-testid="summary-warnings"><span className="stat-label sev-warning">Warnings</span><strong className="stat-value num">{s.warning_count}</strong><span className="stat-hint muted small">Accepted, but worth a look</span></div>
      <div className="stat-card" data-testid="summary-info"><span className="stat-label sev-info">Info</span><strong className="stat-value num">{s.info_count}</strong><span className="stat-hint muted small">Normalisations and notes</span></div>
    </div>
  );
}

const HEAD = <thead><tr><th>Severity</th><th>Sheet</th><th className="right">Row</th><th>Column</th><th>Issue</th><th>Message</th></tr></thead>;

export default function IssuesTable({ issues, truncated }) {
  const [picked, setSeverity] = useState(null);
  const [sheet, setSheet] = useState("");
  const [group, setGroup] = useState(false);
  const counts = useMemo(() => Object.fromEntries(SEVERITIES.map((s) => [s, issues.filter((i) => i.severity === s).length])), [issues]);
  // Default to the first severity that has messages; an explicit choice (including "All") wins.
  const severity = picked !== null ? picked : (SEVERITIES.find((s) => counts[s] > 0) || "");
  const sheets = useMemo(() => [...new Set(issues.map((i) => i.sheet).filter(Boolean))], [issues]);
  const shown = useMemo(() => issues.filter((i) => (!severity || i.severity === severity) && (!sheet || i.sheet === sheet)), [issues, severity, sheet]);
  const grouped = useMemo(() => {
    const m = new Map();
    shown.forEach((i) => { m.set(i.code, [...(m.get(i.code) || []), i]); });
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [shown]);

  const row = (i, idx) => (
    <tr key={idx}>
      <td><span className={`sev-dot sev-${i.severity.toLowerCase()}`} />{humanize(i.severity)}</td>
      <td>{i.sheet ? humanize(i.sheet) : "File"}</td>
      <td className="right num">{i.row ?? "—"}</td>
      <td className="mono small">{i.column || "—"}</td>
      <td><span className="issue-code">{issueCodeLabel(i.code)}</span><span className="mono issue-code-raw">{i.code}</span></td>
      <td>{i.message}</td>
    </tr>
  );

  return (
    <Card title="Validation messages" subtitle="Row numbers refer to the spreadsheet row, including the header." testId="issues-panel">
      <FilterBar>
        <div className="seg" role="group" aria-label="Severity">
          {SEVERITIES.map((s) => (
            <button key={s} type="button" aria-pressed={severity === s} className={`seg-btn sev-${s.toLowerCase()}${severity === s ? " on" : ""}`} onClick={() => setSeverity(s)} data-testid={`issues-filter-${s.toLowerCase()}`}>
              {humanize(s)} <span className="num">{counts[s]}</span>
            </button>
          ))}
          <button type="button" aria-pressed={severity === ""} className={`seg-btn${severity === "" ? " on" : ""}`} onClick={() => setSeverity("")} data-testid="issues-filter-all">All</button>
        </div>
        <Select value={sheet} onChange={(e) => setSheet(e.target.value)} data-testid="issues-sheet-filter" aria-label="Filter by sheet"
          options={sheets.map((s) => ({ value: s, label: humanize(s) }))} placeholder="All sheets" />
        <label className="check"><input type="checkbox" checked={group} onChange={(e) => setGroup(e.target.checked)} data-testid="issues-group-toggle" /> Group by issue type</label>
      </FilterBar>
      {shown.length === 0 ? <p className="muted small" data-testid="issues-empty">No messages for this filter.</p> : group ? (
        <div data-testid="issues-grouped">
          {grouped.map(([code, list]) => (
            <details key={code} className="issue-group">
              <summary><strong>{issueCodeLabel(code)}</strong> <span className="mono issue-code-raw">{code}</span> <span className="num">· {list.length}</span></summary>
              <DataTable compact caption={issueCodeLabel(code)}>{HEAD}<tbody>{list.slice(0, 200).map(row)}</tbody></DataTable>
            </details>
          ))}
        </div>
      ) : (
        <DataTable tall compact caption="Validation messages" testId="issues-table">
          {HEAD}
          <tbody>{shown.slice(0, 500).map(row)}</tbody>
        </DataTable>
      )}
      {(truncated || shown.length > 500) && <p className="muted small">Showing the first messages only.</p>}
    </Card>
  );
}
