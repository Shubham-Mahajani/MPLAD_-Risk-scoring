import { useId, useState } from "react";
import { DETECTOR_ORDER, getDetectorInfo } from "../../shared/constants";
import { getLang, tr, useLang } from "../../app/lang";
import { useWidth } from "./PeerStrip";

const SIGNAL_AT = 25;
const f1 = (v) => Number(v).toFixed(1);

/** Weighted contribution of each detector. Composite = sum(w*s)/sum(w of available); contribution = w*s/sum(w available). */
export function computeContributions(a, lang = getLang()) {
  const weights = a.scoring_config?.weights || {};
  const byType = Object.fromEntries((a.detectors || []).map((d) => [d.detector_type, d]));
  const rows = DETECTOR_ORDER.map((type) => {
    const d = byType[type];
    const info = getDetectorInfo(type, lang);
    const weight = Number(weights[type] ?? 0);
    const available = !!d && d.available && d.normalised_score != null;
    const score = available ? Number(d.normalised_score) : null;
    return { type, label: info?.label || type, short: info?.short || type, weight, available, score, d };
  });
  const wAvail = rows.filter((r) => r.available).reduce((s, r) => s + r.weight, 0);
  rows.forEach((r) => { r.points = r.available && wAvail > 0 ? (r.weight * r.score) / wAvail : null; });
  return { rows, wAvail, wTotal: rows.reduce((s, r) => s + r.weight, 0) };
}

const DRIVER = {
  COST_OUTLIER: (d, lang) => tr(Number(d?.raw_metric?.tier) === 1 ? "sbDriverCostBench" : "sbDriverCostPeer", null, lang),
  PAYMENT_PROGRESS_GAP: (d, lang) => tr(d?.calculation_metadata?.progress_used === "VERIFIED" ? "sbDriverPayVer" : "sbDriverPayRep", null, lang),
  DUPLICATE_SCOPE: (_d, lang) => tr("sbDriverDup", null, lang),
  CONTRACTOR_CONCENTRATION: (_d, lang) => tr("sbDriverConc", null, lang),
};
const QUIET_KEYS = {
  COST_OUTLIER: "sbQuietCost",
  PAYMENT_PROGRESS_GAP: "sbQuietPay",
  DUPLICATE_SCOPE: "sbQuietDup",
  CONTRACTOR_CONCENTRATION: "sbQuietConc",
};
const NA_KEYS = {
  COST_OUTLIER: "sbNaCost",
  PAYMENT_PROGRESS_GAP: "sbNaPay",
  DUPLICATE_SCOPE: "sbNaDup",
  CONTRACTOR_CONCENTRATION: "sbNaConc",
};
const joinList = (xs, lang) => (xs.length <= 1 ? xs.join("") : tr("sbAndJoin", { a: xs.slice(0, -1).join(", "), b: xs[xs.length - 1] }, lang));

/** Deterministic, templated plain-language explanation (no AI). */
export function explainSentence(a, lang = getLang()) {
  const { rows } = computeContributions(a, lang);
  const avail = rows.filter((r) => r.available);
  const unavail = rows.filter((r) => !r.available);
  const unavailList = joinList(unavail.map((r) => tr(NA_KEYS[r.type], null, lang)), lang);
  const unavailText = unavail.length ? tr(unavail.length > 1 ? "sbUnavailMany" : "sbUnavailOne", { list: unavailList }, lang) : "";
  if (a.overall_risk_score == null) {
    const tail = unavailText ? ` ${unavailText[0].toUpperCase()}${unavailText.slice(1)}.` : "";
    return tr("sbNoScoreExplain", { avail: avail.length, total: rows.length, tail }, lang);
  }
  const signals = avail.filter((r) => r.score >= SIGNAL_AT).sort((x, y) => y.points - x.points);
  const quiet = avail.filter((r) => r.score < SIGNAL_AT);
  const parts = [];
  if (signals.length) {
    parts.push(tr("sbMostlyDrivenBy", { items: joinList(signals.slice(0, 2).map((r) => DRIVER[r.type]?.(r.d, lang) || r.label.toLowerCase()), lang) }, lang));
    const rest = signals.slice(2).map((r) => DRIVER[r.type]?.(r.d, lang));
    if (rest.length) parts.push(tr("sbAlso", { items: joinList(rest, lang) }, lang));
  } else {
    parts.push(tr("sbNoCheckRaised", null, lang));
  }
  if (quiet.length) parts.push(joinList(quiet.map((r) => tr(QUIET_KEYS[r.type], null, lang)), lang));
  if (unavailText) parts.push(unavailText);
  return `${parts.join("; ")}.`;
}

function Bar({ rows, wTotal, uid, t }) {
  const [ref, W] = useWidth();
  const H = 74, top = 28, bh = 20, gap = 2;
  const usable = W - gap * (rows.length - 1);
  let cursor = 0;
  const shade = [1, 0.78, 0.58, 0.42];
  return (
    <div ref={ref} className="sb-bar">
      <svg width={W} height={H} role="img" aria-labelledby={`${uid}t ${uid}d`}>
        <title id={`${uid}t`}>{t("sbChartTitle")}</title>
        <desc id={`${uid}d`}>
          {rows.map((r) => t("sbChartItemDesc", {
            label: r.label, w: r.weight,
            detail: r.available ? t("sbChartItemAvail", { score: f1(r.score), pts: f1(r.points) }) : t("sbChartItemUnavail"),
          })).join(". ")}.
        </desc>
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
              <text x={x} y={top + bh + 16} className="ps-label ps-strong">{r.available ? f1(r.score) : t("sbShortUnavailable")}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export default function ScoreBreakdown({ a }) {
  const { lang, t } = useLang();
  const uid = useId().replace(/:/g, "");
  const [table, setTable] = useState(false);
  const { rows, wAvail, wTotal } = computeContributions(a, lang);
  if (!wTotal) return null;
  const score = a.overall_risk_score;
  return (
    <section className="sb" data-testid="score-breakdown" aria-labelledby={`${uid}h2`}>
      <div className="sb-head">
        <h3 className="sb-title" id={`${uid}h2`}>{t("sbWhyTitle")}</h3>
        <button type="button" className="btn btn-ghost btn-sm" aria-pressed={table} onClick={() => setTable((tb) => !tb)} data-testid="breakdown-toggle-table">
          {table ? t("sbShowAsChart") : t("sbShowAsTable")}
        </button>
      </div>
      <p className="sb-sentence" data-testid="breakdown-sentence">{explainSentence(a, lang)}</p>
      <p className="small muted" data-testid="score-disclaimer">
        {t("sbDisclaimer")}
      </p>
      {table ? (
        <table className="sb-table" data-testid="breakdown-table">
          <caption className="sr-only">{t("sbTableCaption")}</caption>
          <thead><tr><th scope="col">{t("sbColCheck")}</th><th scope="col" className="right">{t("sbColWeight")}</th><th scope="col" className="right">{t("rqColScore")}</th><th scope="col" className="right">{t("sbColPointsAdded")}</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.type}>
                <th scope="row">{r.label}</th>
                <td className="right num">{r.weight}%</td>
                <td className="right num">{r.available ? f1(r.score) : t("commonUnavailable")}</td>
                <td className="right num">{r.available ? f1(r.points) : t("sbLeftOut")}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><th scope="row">{t("sbComposite")}</th><td className="right num">{wAvail}%</td><td /><td className="right num">{score != null ? f1(score) : t("sbNoScoreShort")}</td></tr></tfoot>
        </table>
      ) : (
        <>
          <Bar rows={rows} wTotal={wTotal} uid={uid} t={t} />
          <ul className="sb-legend small" data-testid="breakdown-legend">
            {rows.map((r) => (
              <li key={r.type}>
                <span className={`sb-sw${r.available ? "" : " sb-sw-na"}`} />
                <strong>{r.label}</strong>
                <span className="muted">
                  {r.available
                    ? t("sbLegendAvail", { w: r.weight, score: f1(r.score), pts: f1(r.points) })
                    : t("sbLegendUnavail", { w: r.weight })}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="small muted">
        {t("sbFoot1", { w: wAvail })}{score != null ? <>{t("sbFootScore")}<strong className="num">{f1(score)}</strong></> : t("sbFootBelowMin")}.
      </p>
    </section>
  );
}
