import { ProgressBar } from "../../shared/ui";
import { DETECTOR_ORDER, getDetectorInfo } from "../../shared/constants";
import { useLang } from "../../app/lang";

/**
 * Per-detector coverage indicator, reusable (e.g. in the risk queue).
 * Props:
 *   detectors     assessment.detectors[] (absent type = "not run" -> empty pip; available=false -> hatched; available -> filled)
 *   coverage      0-1 weighted coverage (assessment.coverage_score); optional
 *   completeness  0-1 data completeness (assessment.data_completeness.score); optional
 *   minCoverage   0-1 minimum coverage for a band; optional
 *   partial       bool, tints the coverage meter as a warning
 *   compact       bool, pips + text only (no legend, no meters)
 *   showMeters    bool (default: true unless compact)
 */
export default function CoveragePips({ detectors = [], coverage, completeness, minCoverage, partial = false, compact = false, showMeters = !compact }) {
  const { lang, t } = useLang();
  const byType = Object.fromEntries((detectors || []).map((d) => [d.detector_type, d]));
  const states = DETECTOR_ORDER.map((type) => {
    const d = byType[type];
    return { type, label: getDetectorInfo(type, lang)?.label || type, state: !d ? "empty" : d.available ? "filled" : "hatched" };
  });
  const usable = states.filter((s) => s.state === "filled").length;
  const word = { filled: t("cpUsableData"), hatched: t("cpUnavailable"), empty: t("cpNotRun") };
  const summary = t("cpChecksSummary", { usable, total: states.length });
  const aria = `${summary}. ${states.map((s) => `${s.label}: ${word[s.state]}`).join("; ")}.`;
  const pct = (v) => Math.round(Number(v) * 100);
  return (
    <div className={`covp${compact ? " cp-compact" : ""}`} data-testid="coverage-pips">
      <div className="cp-row">
        <span className="cp-pips" role="img" aria-label={aria}>
          {states.map((s) => <span key={s.type} className={`cp-pip cp-${s.state}`} title={`${s.label}: ${word[s.state]}`} />)}
        </span>
        <span className="cp-text" data-testid="coverage-pips-text">{summary}</span>
      </div>
      {!compact && (
        <ul className="cp-legend small muted" aria-hidden="true">
          <li><span className="cp-pip cp-filled" /> {t("cpUsableLegend")}</li>
          <li><span className="cp-pip cp-hatched" /> {t("cpUnavailable")}</li>
          <li><span className="cp-pip cp-empty" /> {t("cpNotRun")}</li>
        </ul>
      )}
      {showMeters && coverage != null && (
        <ProgressBar value={pct(coverage)} label={t("cpCovLabel")} tone={partial ? "warn" : "accent"} />
      )}
      {showMeters && minCoverage != null && <p className="small muted cp-note">{t("cpMinBand", { pct: pct(minCoverage) })}</p>}
      {showMeters && completeness != null && (
        <ProgressBar value={pct(completeness)} label={t("cpCompLabel")} tone="info" />
      )}
    </div>
  );
}
