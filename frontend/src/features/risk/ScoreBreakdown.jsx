import { useId, useState } from "react";
import { DETECTOR_ORDER, DETECTORS } from "../../shared/constants";
import { useWidth } from "./PeerStrip";

const SIGNAL_AT = 25;
const f1 = (v) => Number(v).toFixed(1);

/** Weighted contribution of each detector. Composite = sum(w*s)/sum(w of available); contribution = w*s/sum(w available). */
export function computeContributions(a) {
  const weights = a.scoring_config?.weights || {};
  const byType = Object.fromEntries((a.detectors || []).map((d) => [d.detector_type, d]));
  const rows = DETECTOR_ORDER.map((t) => {
    const d = byType[t];
    const weight = Number(weights[t] ?? 0);
    const available = !!d && d.available && d.normalised_score != null;
    const score = available ? Number(d.normalised_score) : null;
    return { type: t, label: DETECTORS[t]?.label || t, short: DETECTORS[t]?.short || t, weight, available, score, d };
  });
  const wAvail = rows.filter((r) => r.available).reduce((s, r) => s + r.weight, 0);
  rows.forEach((r) => { r.points = r.available && wAvail > 0 ? (r.weight * r.score) / wAvail : null; });
  return { rows, wAvail, wTotal: rows.reduce((s, r) => s + r.weight, 0) };
}

const DRIVER = {
  COST_OUTLIER: (d) => (Number(d?.raw_metric?.tier) === 1 ? "unit cost well above the benchmark rate" : "unit cost high compared with peer projects"),
  PAYMENT_PROGRESS_GAP: (d) => (d?.calculation_metadata?.progress_used === "VERIFIED" ? "payments running ahead of verified progress" : "payments running ahead of reported (unverified) progress"),
  DUPLICATE_SCOPE: () => "similar scope to another project nearby",
  CONTRACTOR_CONCENTRATION: () => "payments concentrated with one contractor",
};
const QUIET = {
  COST_OUTLIER: "cost is in line with peers",
  PAYMENT_PROGRESS_GAP: "payments are in line with progress",
  DUPLICATE_SCOPE: "no close duplicate was found",
  CONTRACTOR_CONCENTRATION: "contractor share is not unusual",
};
const NA = {
  COST_OUTLIER: "cost comparison", PAYMENT_PROGRESS_GAP: "payment-progress check",
  DUPLICATE_SCOPE: "duplicate-scope check", CONTRACTOR_CONCENTRATION: "contractor-concentration check",
};
const join = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** Deterministic, templated plain-language explanation (no AI). */
export function explainSentence(a) {
  const { rows } = computeContributions(a);
  const avail = rows.filter((r) => r.available);
  const unavail = rows.filter((r) => !r.available);
  const unavailText = unavail.length ? `${join(unavail.map((r) => NA[r.type]))} ${unavail.length > 1 ? "were" : "was"} unavailable` : "";
  if (a.overall_risk_score == null) {
    return `No score was given: only ${avail.length} of ${rows.length} checks had usable data, below the minimum needed. This is not zero risk.${unavailText ? ` ${unavailText[0].toUpperCase()}${unavailText.slice(1)}.` : ""}`;
  }
  const signals = avail.filter((r) => r.score >= SIGNAL_AT).sort((x, y) => y.points - x.points);
  const quiet = avail.filter((r) => r.score < SIGNAL_AT);
  const parts = [];
  if (signals.length) {
    parts.push(`Mostly driven by ${join(signals.slice(0, 2).map((r) => DRIVER[r.type]?.(r.d) || r.label.toLowerCase()))}`);
    const rest = signals.slice(2).map((r) => DRIVER[r.type]?.(r.d));
    if (rest.length) parts.push(`also ${join(rest)}`);
  } else {
    parts.push("No check raised a signal above the review threshold");
  }
  if (quiet.length) parts.push(join(quiet.map((r) => QUIET[r.type])));
  if (unavailText) parts.push(unavailText);
  return `${parts.join("; ")}.`;
}

function Bar({ rows, wTotal, uid }) {
  const [ref, W] = useWidth();
  const H = 74, top = 28, bh = 20, gap = 2;
  const usable = W - gap * (rows.length - 1);
  let cursor = 0;
  const shade = [1, 0.78, 0.58, 0.42];
  return (
    <div ref={ref} className="sb-bar">
      <svg width={W} height={H} role="img" aria-labelledby={`${uid}t ${uid}d`}>
        <title id={`${uid}t`}>Weighted detector contributions to the review priority score</title>
        <desc id={`${uid}d`}>{rows.map((r) => `${r.label}: weight ${r.weight} percent, ${r.available ? `score ${f1(r.score)}, adds ${f1(r.points)} points` : "unavailable, left out of the score"}`).join(". ")}.</desc>
        <defs>
          <pattern id={`${uid}h`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" className="sb-hatch-bg" /><line x1="0" y1="0" x2="0" y2="6" className="sb-hatch-line" strokeWidth="2" />
          </pattern>
        </defs>
        {rows.map((r, i) => {
          const w = (r.weight / wTotal) * usable;
          const x = cursor + i * gap;
          cursor += w;
          const fill = r.available ? (r.score / 100) * w : 0;
          return (
            <g key={r.type}>
              <text x={x} y={top - 8} className="ps-label sb-top">{w > 112 ? `${r.short} ${r.weight}%` : `${r.weight}%`}</text>
              <rect x={x} y={top} width={w} height={bh} rx="4" className={r.available ? "sb-track" : "sb-na"} fill={r.available ? undefined : `url(#${uid}h)`} />
              {r.available && fill > 0 && <rect x={x} y={top} width={Math.max(fill, 3)} height={bh} rx="4" className="sb-fill" fillOpacity={shade[i]} />}
              <text x={x} y={top + bh + 16} className="ps-label ps-strong">{r.available ? f1(r.score) : "n/a"}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export default function ScoreBreakdown({ a }) {
  const uid = useId().replace(/:/g, "");
  const [table, setTable] = useState(false);
  const { rows, wAvail, wTotal } = computeContributions(a);
  if (!wTotal) return null;
  const score = a.overall_risk_score;
  return (
    <section className="sb" data-testid="score-breakdown" aria-labelledby={`${uid}h2`}>
      <div className="sb-head">
        <h3 className="sb-title" id={`${uid}h2`}>Why this ranks here</h3>
        <button type="button" className="btn btn-ghost btn-sm" aria-pressed={table} onClick={() => setTable((t) => !t)} data-testid="breakdown-toggle-table">
          {table ? "Show as chart" : "Show as table"}
        </button>
      </div>
      <p className="sb-sentence" data-testid="breakdown-sentence">{explainSentence(a)}</p>
      <p className="small muted" data-testid="score-disclaimer">
        Review priority score (0–100) — not a probability of fraud. It orders cases for human review.
      </p>
      {table ? (
        <table className="sb-table" data-testid="breakdown-table">
          <caption className="sr-only">Detector contributions to the review priority score</caption>
          <thead><tr><th scope="col">Check</th><th scope="col" className="right">Weight</th><th scope="col" className="right">Score</th><th scope="col" className="right">Points added</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.type}>
                <th scope="row">{r.label}</th>
                <td className="right num">{r.weight}%</td>
                <td className="right num">{r.available ? f1(r.score) : "Unavailable"}</td>
                <td className="right num">{r.available ? f1(r.points) : "left out"}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><th scope="row">Composite</th><td className="right num">{wAvail}%</td><td /><td className="right num">{score != null ? f1(score) : "No score"}</td></tr></tfoot>
        </table>
      ) : (
        <>
          <Bar rows={rows} wTotal={wTotal} uid={uid} />
          <ul className="sb-legend small" data-testid="breakdown-legend">
            {rows.map((r) => (
              <li key={r.type}>
                <span className={`sb-sw${r.available ? "" : " sb-sw-na"}`} />
                <strong>{r.label}</strong>
                <span className="muted">{r.available ? ` · weight ${r.weight}% · score ${f1(r.score)} · adds ${f1(r.points)} pts` : ` · weight ${r.weight}% · unavailable, left out (not zero risk)`}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="small muted">
        Each segment is as wide as its weight; the dark part shows that check&apos;s score. The composite is the weighted average of the checks with usable data
        ({wAvail}% of the weight){score != null ? <>, giving <strong className="num">{f1(score)}</strong></> : ", which was below the minimum, so no score is shown"}.
      </p>
    </section>
  );
}
