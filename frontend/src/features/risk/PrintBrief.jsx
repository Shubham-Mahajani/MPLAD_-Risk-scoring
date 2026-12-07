import { createPortal } from "react-dom";
import { Printer } from "lucide-react";
import { useFetch } from "../../shared/hooks";
import { describeDetector } from "../../shared/riskUtils";
import { formatDateTime } from "../../shared/ui";
import { formatINRFull, formatScore } from "../../shared/format";
import { getDetectorInfo, labelConfidence, labelProjectStatus, labelReviewPriority, labelRiskBand } from "../../shared/constants";
import { useLang } from "../../app/lang";
import { explainSentence } from "./ScoreBreakdown";
import "./print.css";

const pct = (v) => (v == null ? "-" : `${Math.round(Number(v) * 100)}%`);

/**
 * "Print case brief" button + a hidden .print-only block (portalled to <body>) that print.css reveals while hiding the app.
 * Props: a (latest assessment), project. Fetches assessment history itself (cached) for the history list.
 */
export default function PrintBrief({ a, project }) {
  const { lang, t } = useLang();
  const projectId = project?.id || a?.project_id;
  const { data: history, error } = useFetch(projectId ? `/projects/${projectId}/risk-assessments` : null, { page_size: 50 }, { enabled: !!projectId });
  if (!a) return null;
  const hist = history ? [...history].sort((x, y) => y.assessment_version - x.assessment_version) : [];
  const weights = a.scoring_config?.weights || {};
  const paid = (project?.payments || []).filter((p) => p.record_status !== "WITHDRAWN").reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const hasScore = a.overall_risk_score != null;

  const brief = (
    <div className="print-only" data-testid="print-brief" lang={lang}>
      <p className="pb-banner"><strong>{t("pbBannerLead")}</strong>{t("pbBannerTail")}</p>
      <h1 className="pb-title">{t("pbTitle")}</h1>
      <h2 className="pb-h2">{project?.title || t("pbProjFallback")}</h2>
      <table className="pb-kv">
        <tbody>
          <tr><th>{t("pbProjectId")}</th><td>{project?.source_project_id || projectId || "-"}</td><th>{t("projColDistrict")}</th><td>{project?.district?.name || project?.district_name || "-"}</td></tr>
          <tr><th>{t("projColStatus")}</th><td>{labelProjectStatus(project?.project_status, lang)}</td><th>{t("pbPrinted")}</th><td>{formatDateTime(new Date().toISOString())}</td></tr>
          <tr><th>{t("projFactSanctioned")}</th><td>{formatINRFull(project?.sanctioned_amount)}</td><th>{t("projFactEstimated")}</th><td>{formatINRFull(project?.estimated_amount)}</td></tr>
          <tr><th>{t("projFactPaymentsRecorded")}</th><td>{project?.payments ? formatINRFull(paid) : "-"}</td><th>{t("projFactQuantity")}</th><td>{project?.quantity ? `${project.quantity} ${project.unit_of_measure || ""}` : "-"}</td></tr>
        </tbody>
      </table>

      <h2 className="pb-h2">{t("rpPriorityScore")}</h2>
      <p className="pb-score">
        <span className="pb-score-num">{hasScore ? a.overall_risk_score : t("sbNoScoreShort")}</span>{hasScore ? " / 100" : ""}
        {t("pbBandLabel", { band: labelRiskBand(a.risk_band, lang) })} · {labelReviewPriority(a.risk_band, lang) || a.review_priority}
      </p>
      <p>{t("pbFormulaNote")}</p>
      <p>{explainSentence(a, lang)}</p>
      <p>{t("pbCovSummary", { cov: pct(a.coverage_score), comp: pct(a.data_completeness?.score), minNote: a.scoring_config?.min_coverage != null ? t("pbMinNote", { min: pct(a.scoring_config.min_coverage) }) : "" })}</p>

      <h2 className="pb-h2">{t("pbChecksHeading")}</h2>
      {(a.detectors || []).map((d) => (
        <section key={d.detector_type} className="pb-det">
          <h3 className="pb-h3">{getDetectorInfo(d.detector_type, lang)?.label || d.detector_type} <span className="pb-weak">{t("pbDetWeight", { w: weights[d.detector_type] ?? "-" })}</span></h3>
          <p>
            {d.available
              ? t("pbDetScoreLine", { score: formatScore(d.normalised_score), sev: labelRiskBand(d.severity, lang), conf: labelConfidence(d.confidence, lang).toLowerCase() })
              : t("pbDetUnavailLine")}. {d.reason}
          </p>
          {d.available && (
            <ul className="pb-list">
              {describeDetector(d, lang).map((r) => <li key={r.label}>{r.label}: {r.value}{r.note ? ` (${r.note})` : ""}</li>)}
            </ul>
          )}
          {d.evidence_refs?.length > 0 && <p className="pb-weak">{t("pbEvidenceRefs", { refs: d.evidence_refs.join(", ") })}</p>}
        </section>
      ))}

      <h2 className="pb-h2">{t("pbSnapshotHeading")}</h2>
      <p className="pb-mono">{t("pbSnapshotHash", { hash: a.input_snapshot_hash || "-" })}</p>
      <p>{t("pbConfigRunAssessed", { ver: a.scoring_config_version, run: a.assessment_version, when: formatDateTime(a.assessed_at) })}</p>

      <h2 className="pb-h2">{t("rpLimitations")}</h2>
      {(a.limitations || []).length > 0
        ? <ul className="pb-list">{a.limitations.map((l, i) => <li key={`${i}-${l}`}>{l}</li>)}</ul>
        : <p>{t("pbNoLimitations")}</p>}
      <p>{t("pbLimitationsDisclaimer")}</p>

      <h2 className="pb-h2">{t("pbHistoryHeading")}</h2>
      {error ? <p>{t("pbHistoryNoAccess")}</p> : hist.length === 0 ? <p>{t("pbHistoryNone")}</p> : (
        <table className="pb-grid">
          <thead><tr><th>{t("pbColRun")}</th><th>{t("pbColBand")}</th><th>{t("rqColScore")}</th><th>{t("pbColCoverage")}</th><th>{t("pbColConfig")}</th><th>{t("pbColAssessed")}</th></tr></thead>
          <tbody>
            {hist.map((h) => <tr key={h.id}><td>v{h.assessment_version}</td><td>{labelRiskBand(h.risk_band, lang)}</td><td>{h.overall_risk_score ?? "-"}</td><td>{pct(h.coverage_score)}</td><td>{h.scoring_config_version}</td><td>{formatDateTime(h.assessed_at)}</td></tr>)}
          </tbody>
        </table>
      )}

      <section className="pb-outcome">
        <h2 className="pb-h2">{t("pbOutcomeHeading")}</h2>
        <p>{t("pbOutcomeNote")}</p>
        <div className="pb-box"><span>{t("pbOutcomeLabel")}</span></div>
        <div className="pb-box pb-box-tall"><span>{t("pbRationaleLabel")}</span></div>
        <div className="pb-sign"><div className="pb-box"><span>{t("pbReviewerLabel")}</span></div><div className="pb-box"><span>{t("projColDate")}</span></div></div>
      </section>
    </div>
  );

  // Hide the app and reveal only the brief for THIS print job; always clean up so later prints (Help page, Ctrl+P) stay normal.
  const printBrief = () => {
    const root = document.documentElement;
    const mq = window.matchMedia ? window.matchMedia("print") : null;
    let timer;
    const done = () => {
      root.classList.remove("printing-brief");
      window.removeEventListener("afterprint", done);
      if (mq && mq.removeEventListener) mq.removeEventListener("change", onMq);
      clearTimeout(timer);
    };
    const onMq = (e) => { if (!e.matches) done(); };
    root.classList.add("printing-brief");
    window.addEventListener("afterprint", done);
    if (mq && mq.addEventListener) mq.addEventListener("change", onMq);
    timer = setTimeout(done, 120000);
    window.print();
  };

  return (
    <>
      <button type="button" className="btn btn-ghost btn-sm pb-btn" onClick={printBrief} data-testid="print-case-brief">
        <Printer size={14} aria-hidden="true" /> {t("pbPrintBtn")}
      </button>
      {createPortal(brief, document.body)}
    </>
  );
}
