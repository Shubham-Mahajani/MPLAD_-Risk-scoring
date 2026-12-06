import { useEffect, useId, useRef, useState } from "react";

const inr = (v) => (v === null || v === undefined || v === "" || Number.isNaN(Number(v)) ? "unavailable"
  : `₹${Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`);

/** Measure an element's width (px) so SVG text is drawn at true size on every viewport. */
export function useWidth(fallback = 320) {
  const ref = useRef(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const set = () => setW(Math.max(200, Math.floor(el.getBoundingClientRect().width)));
    set();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/**
 * Box-plot style strip for the cost-outlier detector.
 * Props: m (detector raw_metric: unit_cost, peer_q1, peer_median, peer_q3, upper_threshold, benchmark_rate, tier), testId.
 * Tier 1 draws only the project marker and the benchmark-rate marker; tiers 2/3 draw the Q1-median-Q3 box and the upper threshold.
 * Exposes role="img" with <title>/<desc>, and the same values as visible text below.
 */
export default function PeerStrip({ m, testId = "cost-range-bar" }) {
  const uid = useId().replace(/:/g, "");
  const [ref, W] = useWidth();
  const tier1 = Number(m.tier) === 1;
  const unit = Number(m.unit_cost);
  const bench = Number(m.benchmark_rate);
  const q1 = Number(m.peer_q1), med = Number(m.peer_median), q3 = Number(m.peer_q3), thr = Number(m.upper_threshold);
  const pts = tier1 ? [unit, bench] : [unit, q1, med, q3, thr];
  if (pts.some((x) => !Number.isFinite(x))) return null;

  const lo = Math.min(...pts), hi = Math.max(...pts);
  const pad = (hi - lo || hi || 1) * 0.12;
  const min = Math.max(0, lo - pad), max = hi + pad;
  const L = 12, R = 12, H = 96, midY = 52, boxH = 22;
  const x = (v) => L + ((v - min) / (max - min)) * (W - L - R);
  const anchor = (px) => (px < 70 ? "start" : px > W - 70 ? "end" : "middle");

  const title = tier1 ? "Unit cost compared with benchmark rate" : "Unit cost compared with peer projects";
  const desc = tier1
    ? `Project unit cost ${inr(unit)} against labelled benchmark rate ${inr(bench)}.`
    : `Project unit cost ${inr(unit)}. Peer range: lower quartile ${inr(q1)}, median ${inr(med)}, upper quartile ${inr(q3)}. Upper threshold ${inr(thr)}.${unit > thr ? " The project is above the upper threshold." : unit > q3 ? " The project is above the upper quartile." : " The project is within or below the upper quartile."}`;

  return (
    <figure className="peerstrip" data-testid={testId} ref={ref}>
      <svg width={W} height={H} role="img" aria-labelledby={`${uid}t ${uid}d`} className="peerstrip-svg">
        <title id={`${uid}t`}>{title}</title>
        <desc id={`${uid}d`}>{desc}</desc>
        <line x1={L} x2={W - R} y1={midY} y2={midY} className="ps-axis" />
        {!tier1 && (
          <>
            <rect x={x(q1)} y={midY - boxH / 2} width={Math.max(2, x(q3) - x(q1))} height={boxH} rx="3" className="ps-box" />
            <line x1={x(med)} x2={x(med)} y1={midY - boxH / 2} y2={midY + boxH / 2} className="ps-median" />
            <line x1={x(thr)} x2={x(thr)} y1={midY - boxH / 2 - 4} y2={midY + boxH / 2 + 4} className="ps-thr" />
            <text x={x(thr)} y={H - 6} textAnchor={anchor(x(thr))} className="ps-label">Upper threshold</text>
            <text x={x(med)} y={midY + boxH / 2 + 18} textAnchor={Math.abs(x(med) - x(thr)) < 90 ? "end" : "middle"} className="ps-label">Peer median</text>
          </>
        )}
        {tier1 && (
          <>
            <line x1={x(bench)} x2={x(bench)} y1={midY - boxH / 2 - 4} y2={midY + boxH / 2 + 4} className="ps-thr" />
            <text x={x(bench)} y={H - 6} textAnchor={anchor(x(bench))} className="ps-label">Benchmark rate</text>
          </>
        )}
        <path d={`M${x(unit)} ${midY - 12} l8 12 l-8 12 l-8 -12 z`} className="ps-marker" />
        <text x={x(unit)} y={midY - 20} textAnchor={anchor(x(unit))} className="ps-label ps-strong">This project {inr(unit)}</text>
      </svg>
      <figcaption className="small muted">
        {tier1
          ? <>Benchmark rate {inr(bench)} · this project {inr(unit)}</>
          : <>Peer Q1 {inr(q1)} · median {inr(med)} · Q3 {inr(q3)} · upper threshold {inr(thr)} · this project {inr(unit)}</>}
      </figcaption>
    </figure>
  );
}
