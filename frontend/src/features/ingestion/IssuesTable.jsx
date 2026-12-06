import { useMemo, useState } from "react";
import { Card, DataTable, FilterBar, Select, humanize } from "../../shared/ui";
import { getLang, useLang } from "../../app/lang";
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

export const ISSUE_CODE_LABELS_HI = {
  AGENCY_DISTRICT_MISMATCH: "एजेंसी इस ज़िले में पंजीकृत नहीं है",
  BLANK_REQUIRED: "आवश्यक मान खाली है",
  BLANK_VALUE: "खाली मान",
  DATE_ORDER: "तिथियों का क्रम गलत है",
  DUPLICATE_EXISTING: "रजिस्टर में पहले से मौजूद है",
  DUPLICATE_ID: "कार्यपुस्तिका में डुप्लिकेट आईडी",
  FORMULA_CELL: "फ़ॉर्मूला सेल अनदेखा किया गया",
  IGNORED_COLUMN: "स्तंभ अनदेखा किया गया",
  IGNORED_SHEET: "शीट अनदेखी की गई",
  INCOMPLETE_COORDINATES: "अधूरे निर्देशांक",
  INVALID_COORDINATES: "अमान्य निर्देशांक",
  INVALID_DATE: "अमान्य तिथि",
  INVALID_ENUM: "मान अनुमत सूची में नहीं है",
  INVALID_NUMBER: "अमान्य संख्या",
  MISSING_COLUMN: "स्तंभ अनुपस्थित",
  MISSING_SHEET: "शीट अनुपस्थित",
  NEGATIVE_AMOUNT: "ऋणात्मक राशि",
  NORMALISED: "मान सामान्यीकृत किया गया",
  OPTIONAL_OMITTED: "वैकल्पिक मान छोड़ा गया",
  OUT_OF_RANGE: "मान निर्धारित सीमा से बाहर",
  OUT_OF_SCOPE: "आपके क्षेत्राधिकार से बाहर",
  QUANTITY_WITHOUT_UNIT: "इकाई के बिना मात्रा",
  REFERENCE_ONLY: "केवल संदर्भ डेटा",
  REJECTED_REFERENCE: "अस्वीकृत पंक्ति को संदर्भित करता है",
  REUSED_REFERENCE: "मौजूदा रिकॉर्ड पुनः प्रयुक्त",
  UNKNOWN_REFERENCE: "अज्ञात रिकॉर्ड को संदर्भित करता है",
  UNSUPPORTED_UNIT: "असमर्थित इकाई",
  FILE_TOO_LARGE: "फ़ाइल बहुत बड़ी है",
};

export const issueCodeLabel = (c, lang = getLang()) => (
  (lang === "hi" ? ISSUE_CODE_LABELS_HI[c] : ISSUE_CODE_LABELS[c]) || ISSUE_CODE_LABELS[c] || humanize((c || "").toLowerCase())
);

const SHEET_KEY = {
  projects: "ingSheetProjects",
  payments: "ingSheetPayments",
  contractors: "ingSheetContractors",
  progress: "ingSheetProgress",
  documents: "ingSheetDocuments",
};
const SEV_KEY = { ERROR: "issErrHeading", WARNING: "issWarnHeading", INFO: "issInfoHeading" };

export function SeverityCards({ s }) {
  const { t } = useLang();
  return (
    <div className="stat-grid ing-summary" data-testid="validation-summary">
      <div className="stat-card" data-testid="summary-errors"><span className="stat-label sev-error">{t("issErrHeading")}</span><strong className="stat-value num">{s.error_count}</strong><span className="stat-hint muted small">{t("issErrHint")}</span></div>
      <div className="stat-card" data-testid="summary-warnings"><span className="stat-label sev-warning">{t("issWarnHeading")}</span><strong className="stat-value num">{s.warning_count}</strong><span className="stat-hint muted small">{t("issWarnHint")}</span></div>
      <div className="stat-card" data-testid="summary-info"><span className="stat-label sev-info">{t("issInfoHeading")}</span><strong className="stat-value num">{s.info_count}</strong><span className="stat-hint muted small">{t("issInfoHint")}</span></div>
    </div>
  );
}

export default function IssuesTable({ issues, truncated }) {
  const { lang, t } = useLang();
  const [picked, setSeverity] = useState(null);
  const [sheet, setSheet] = useState("");
  const [group, setGroup] = useState(false);
  const counts = useMemo(() => Object.fromEntries(SEVERITIES.map((s) => [s, issues.filter((i) => i.severity === s).length])), [issues]);
  const severity = picked !== null ? picked : (SEVERITIES.find((s) => counts[s] > 0) || "");
  const sheets = useMemo(() => [...new Set(issues.map((i) => i.sheet).filter(Boolean))], [issues]);
  const shown = useMemo(() => issues.filter((i) => (!severity || i.severity === severity) && (!sheet || i.sheet === sheet)), [issues, severity, sheet]);
  const grouped = useMemo(() => {
    const m = new Map();
    shown.forEach((i) => { m.set(i.code, [...(m.get(i.code) || []), i]); });
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [shown]);

  const sheetLabel = (s) => (SHEET_KEY[s] ? t(SHEET_KEY[s]) : humanize(s));
  const sevLabel = (s) => (SEV_KEY[s] ? t(SEV_KEY[s]) : humanize(s));

  const head = <thead><tr><th>{t("issColSeverity")}</th><th>{t("issColSheet")}</th><th className="right">{t("issColRow")}</th><th>{t("issColColumn")}</th><th>{t("issColIssue")}</th><th>{t("issColMessage")}</th></tr></thead>;

  const row = (i, idx) => (
    <tr key={idx}>
      <td><span className={`sev-dot sev-${i.severity.toLowerCase()}`} />{sevLabel(i.severity)}</td>
      <td>{i.sheet ? sheetLabel(i.sheet) : t("issFile")}</td>
      <td className="right num">{i.row ?? "—"}</td>
      <td className="mono small">{i.column || "—"}</td>
      <td><span className="issue-code">{issueCodeLabel(i.code, lang)}</span><span className="mono issue-code-raw">{i.code}</span></td>
      <td>{i.message}</td>
    </tr>
  );

  return (
    <Card title={t("issPanelTitle")} subtitle={t("issPanelSub")} testId="issues-panel">
      <FilterBar>
        <div className="seg" role="group" aria-label={t("issSeverityAria")}>
          {SEVERITIES.map((s) => (
            <button key={s} type="button" aria-pressed={severity === s} className={`seg-btn sev-${s.toLowerCase()}${severity === s ? " on" : ""}`} onClick={() => setSeverity(s)} data-testid={`issues-filter-${s.toLowerCase()}`}>
              {sevLabel(s)} <span className="num">{counts[s]}</span>
            </button>
          ))}
          <button type="button" aria-pressed={severity === ""} className={`seg-btn${severity === "" ? " on" : ""}`} onClick={() => setSeverity("")} data-testid="issues-filter-all">{t("commonAll")}</button>
        </div>
        <Select value={sheet} onChange={(e) => setSheet(e.target.value)} data-testid="issues-sheet-filter" aria-label={t("issFilterBySheetAria")}
          options={sheets.map((s) => ({ value: s, label: sheetLabel(s) }))} placeholder={t("issAllSheets")} />
        <label className="check"><input type="checkbox" checked={group} onChange={(e) => setGroup(e.target.checked)} data-testid="issues-group-toggle" /> {t("issGroupToggle")}</label>
      </FilterBar>
      {shown.length === 0 ? <p className="muted small" data-testid="issues-empty">{t("issNoMatch")}</p> : group ? (
        <div data-testid="issues-grouped">
          {grouped.map(([code, list]) => (
            <details key={code} className="issue-group">
              <summary><strong>{issueCodeLabel(code, lang)}</strong> <span className="mono issue-code-raw">{code}</span> <span className="num">· {list.length}</span></summary>
              <DataTable compact caption={issueCodeLabel(code, lang)}>{head}<tbody>{list.slice(0, 200).map(row)}</tbody></DataTable>
            </details>
          ))}
        </div>
      ) : (
        <DataTable tall compact caption={t("issPanelTitle")} testId="issues-table">
          {head}
          <tbody>{shown.slice(0, 500).map(row)}</tbody>
        </DataTable>
      )}
      {(truncated || shown.length > 500) && <p className="muted small">{t("issTruncated")}</p>}
    </Card>
  );
}
