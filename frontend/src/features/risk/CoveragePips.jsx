import { ProgressBar } from "../../shared/ui";
import { DETECTOR_ORDER, DETECTORS } from "../../shared/constants";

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
  const byType = Object.fromEntries((detectors || []).map((d) => [d.detector_type, d]));
  const states = DETECTOR_ORDER.map((t) => {
    const d = byType[t];
    return { type: t, label: DETECTORS[t]?.label || t, state: !d ? "empty" : d.available ? "filled" : "hatched" };
  });
  const usable = states.filter((s) => s.state === "filled").length;
  const WORD = { filled: "usable data", hatched: "unavailable", empty: "not run" };
  const aria = `${usable} of ${states.length} checks had usable data. ${states.map((s) => `${s.label}: ${WORD[s.state]}`).join("; ")}.`;
  const pct = (v) => Math.round(Number(v) * 100);
  return (
    <div className={`cp${compact ? " cp-compact" : ""}`} data-testid="coverage-pips">
      <div className="cp-row">
        <span className="cp-pips" role="img" aria-label={aria}>
          {states.map((s) => <span key={s.type} className={`cp-pip cp-${s.state}`} title={`${s.label}: ${WORD[s.state]}`} />)}
        </span>
        <span className="cp-text" data-testid="coverage-pips-text">{usable} of {states.length} checks had usable data</span>
      </div>
      {!compact && (
        <ul className="cp-legend small muted" aria-hidden="true">
          <li><span className="cp-pip cp-filled" /> usable</li>
          <li><span className="cp-pip cp-hatched" /> unavailable</li>
          <li><span className="cp-pip cp-empty" /> not run</li>
        </ul>
      )}
      {showMeters && coverage != null && (
        <ProgressBar value={pct(coverage)} label="Coverage: share of score weight with usable data" tone={partial ? "warn" : "accent"} />
      )}
      {showMeters && minCoverage != null && <p className="small muted cp-note">Minimum for a band: {pct(minCoverage)}%.</p>}
      {showMeters && completeness != null && (
        <ProgressBar value={pct(completeness)} label="Data completeness: required project fields present" tone="info" />
      )}
    </div>
  );
}
