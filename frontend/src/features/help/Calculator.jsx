import { useId, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Badge, RiskBadge } from "../../shared/ui";
import { useLang } from "../../app/lang";
import { labelRiskBand } from "../../shared/constants";

/* Illustrative, client-side only. Mirrors backend scoring/composite.py:
   score = sum(w*s)/sum(available w); coverage = available w / all w. */
const EXAMPLE = { scores: [80, 60, 20, 40], avail: [true, true, true, true], minCov: 50 };

const bandFor = (s) => (s >= 75 ? "CRITICAL" : s >= 50 ? "HIGH" : s >= 25 ? "MEDIUM" : "LOW");
const r2 = (n) => Math.round(n * 100) / 100;

export default function Calculator({ t, detectors }) {
  const { lang, t: trUi } = useLang();
  const uid = useId();
  const [weights, setWeights] = useState(detectors.map((d) => d.weight));
  const [scores, setScores] = useState(EXAMPLE.scores);
  const [avail, setAvail] = useState(EXAMPLE.avail);
  const [minCov, setMinCov] = useState(EXAMPLE.minCov);

  const set = (setter, i, v) => setter((a) => a.map((x, j) => (j === i ? v : x)));
  const reset = () => {
    setWeights(detectors.map((d) => d.weight)); setScores(EXAMPLE.scores); setAvail(EXAMPLE.avail); setMinCov(EXAMPLE.minCov);
  };

  const total = weights.reduce((a, b) => a + b, 0);
  const availW = weights.reduce((a, w, i) => a + (avail[i] ? w : 0), 0);
  const coverage = total ? availW / total : 0;
  const composite = availW ? r2(weights.reduce((a, w, i) => a + (avail[i] ? w * scores[i] : 0), 0) / availW) : null;
  const insufficient = composite === null || coverage * 100 < minCov;
  const band = insufficient ? "NOT_ASSESSED" : bandFor(composite);
  const covPct = Math.round(coverage * 100);
  const naText = trUi("sbShortUnavailable");

  const parts = detectors.map((d, i) => (avail[i]
    ? `${weights[i]} × ${scores[i]} = ${r2(weights[i] * scores[i])}` : null));
  const working = parts.some(Boolean)
    ? `(${parts.filter(Boolean).join(" + ")}) / ${availW} = ${composite}` : t.noneAvailable;

  return (
    <div className="hc-calc card" data-testid="help-calculator">
      <h3 className="hc-calc-title">{t.title}</h3>
      <p className="notice warn hc-callout">{t.note}</p>

      <div className="hc-calc-grid">
        <fieldset className="hc-calc-in">
          <legend>{t.detectorsLegend}</legend>
          {detectors.map((d, i) => {
            const id = `${uid}-${d.id}`;
            return (
              <div className="hc-calc-row" key={d.id}>
                <div className="hc-calc-name">
                  <strong>{d.name}</strong>
                  <label className="check">
                    <input type="checkbox" checked={avail[i]} onChange={(e) => set(setAvail, i, e.target.checked)} />
                    <span>{t.availableLabel(d.name)}</span>
                  </label>
                </div>
                <label htmlFor={`${id}-s`} className="hc-range">
                  <span>{t.scoreLabel(d.name)}</span>
                  <output htmlFor={`${id}-s`}>{avail[i] ? scores[i] : naText}</output>
                </label>
                <input id={`${id}-s`} type="range" min="0" max="100" step="1" value={scores[i]} disabled={!avail[i]}
                  onChange={(e) => set(setScores, i, Number(e.target.value))} />
                <label htmlFor={`${id}-w`} className="hc-range">
                  <span>{t.weightLabel(d.name)}</span>
                  <output htmlFor={`${id}-w`}>{weights[i]}</output>
                </label>
                <input id={`${id}-w`} type="range" min="0" max="100" step="5" value={weights[i]}
                  onChange={(e) => set(setWeights, i, Number(e.target.value))} />
              </div>
            );
          })}
          <div className="hc-calc-row">
            <label htmlFor={`${uid}-mc`} className="hc-range"><span>{t.minCovLabel}</span><output htmlFor={`${uid}-mc`}>{minCov}%</output></label>
            <input id={`${uid}-mc`} type="range" min="0" max="100" step="5" value={minCov} onChange={(e) => setMinCov(Number(e.target.value))} />
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={reset}><RotateCcw size={14} aria-hidden="true" /> {t.reset}</button>
        </fieldset>

        <div className="hc-calc-out" aria-labelledby={`${uid}-res`}>
          <h4 id={`${uid}-res`}>{t.resultTitle}</h4>
          <dl>
            <div><dt>{t.composite}</dt><dd className="hc-big">{composite === null ? naText : composite}</dd></div>
            <div><dt>{t.coverage}</dt><dd className="hc-big">{covPct}%</dd></div>
            <div><dt>{t.band}</dt><dd><RiskBadge band={band} /></dd></div>
          </dl>
          <div className="hc-bar" role="img" aria-label={`${t.coverage} ${covPct}%`}>
            <span style={{ width: `${covPct}%` }} />
          </div>
          {insufficient && <p className="hint">{composite === null ? t.noneAvailable : t.insufficient}</p>}
          {total !== 100 && total > 0 && <p className="hint">{t.weightsNote(total)}</p>}
          <p className="hc-working"><Badge tone="muted">{t.working}</Badge> <code>{working}</code></p>
          <p className="sr-only" role="status">
            {t.live(composite === null ? naText : composite, covPct, labelRiskBand(band, lang).toLowerCase())}
          </p>
        </div>
      </div>
    </div>
  );
}
