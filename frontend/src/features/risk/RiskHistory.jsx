import { Fragment, useState } from "react";
import { useFetch } from "../../shared/hooks";
import { useLang } from "../../app/lang";
import { DataTable, Empty, ErrorNote, RiskBadge, Skeleton, formatDateTime } from "../../shared/ui";
import { detectorLabel } from "./DetectorCard";
import "./panel.css";

const pct = (v) => `${Math.round(Number(v) * 100)}%`;

function scoreOf(a, type) {
  const d = (a.detectors || []).find((x) => x.detector_type === type);
  if (!d) return undefined;
  return d.available ? d.normalised_score : null;
}

function Deltas({ a, prev, lang, t }) {
  const types = Array.from(new Set([...(a.detectors || []), ...((prev && prev.detectors) || [])].map((d) => d.detector_type))).sort();
  return (
    <ul className="rh-compare small" data-testid="history-deltas">
      {types.map((tp) => {
        const cur = scoreOf(a, tp);
        const old = prev ? scoreOf(prev, tp) : undefined;
        const fmt = (v) => (v === null || v === undefined ? t("commonUnavailable").toLowerCase() : Number(v).toFixed(1));
        let delta = null;
        if (prev && cur !== null && cur !== undefined && old !== null && old !== undefined) {
          const dv = cur - old;
          delta = <span className={dv > 0 ? "rh-delta-up" : dv < 0 ? "rh-delta-down" : "muted"}>{dv > 0 ? "+" : ""}{dv.toFixed(1)}</span>;
        }
        return (
          <li key={tp}>
            <strong>{detectorLabel(tp, lang)}</strong>: {fmt(cur)}
            {prev
              ? (lang === "hi"
                ? <> (पिछला {fmt(old)}{delta ? <>, बदलाव {delta}</> : ", तुलना योग्य नहीं"})</>
                : <> (previous {fmt(old)}{delta ? <>, change {delta}</> : ", change not comparable"})</>)
              : <span className="muted">{t("rhFirstAssessment")}</span>}
          </li>
        );
      })}
    </ul>
  );
}

export default function RiskHistory({ projectId }) {
  const { lang, t } = useLang();
  const [open, setOpen] = useState(null);
  const { data, error, reload: load } = useFetch(`/projects/${projectId}/risk-assessments`, { page_size: 50 });
  const items = data;

  if (error) {
    if (error.status === 403) return <p className="notice" data-testid="history-forbidden">{t("rhForbidden")}</p>;
    return (
      <div data-testid="history-error">
        <ErrorNote error={error} />
        <button type="button" className="btn btn-ghost btn-sm" onClick={load}>{t("commonRetry")}</button>
      </div>
    );
  }
  if (!items) return <Skeleton lines={4} testId="history-loading" />;
  if (items.length === 0) return <Empty title={t("rhEmptyTitle")} testId="history-empty">{t("rhEmptyBody")}</Empty>;

  const sorted = [...items].sort((x, y) => y.assessment_version - x.assessment_version);
  return (
    <section data-testid="risk-history" aria-label={t("rhAria")}>
      <p className="kicker">{t("rhKicker")}</p>
      <DataTable caption={t("rhAria")} compact>
        <thead>
          <tr><th>{t("projVersionLabel")}</th><th>{t("pbColBand")}</th><th className="right">{t("rqColScore")}</th><th className="right">{t("pbColCoverage")}</th><th>{t("pbColConfig")}</th><th>{t("pbColAssessed")}</th><th>{t("rhColBy")}</th><th><span className="sr-only">{t("rhDetailsSr")}</span></th></tr>
        </thead>
        <tbody>
          {sorted.map((a, i) => {
            const prev = sorted[i + 1];
            const isOpen = open === a.id;
            return (
              <Fragment key={a.id}>
                <tr data-testid={`history-row-${a.assessment_version}`}>
                  <td className="num">v{a.assessment_version}{a.is_latest ? <span className="muted small">{t("rhLatestTag")}</span> : null}</td>
                  <td><RiskBadge band={a.risk_band} /></td>
                  <td className="right num">{a.overall_risk_score ?? "—"}</td>
                  <td className="right num">{pct(a.coverage_score)}</td>
                  <td className="mono small">{a.scoring_config_version}</td>
                  <td className="small">{formatDateTime(a.assessed_at)}</td>
                  <td className="mono small" title={a.assessed_by}>{a.assessed_by ? String(a.assessed_by).slice(0, 8) : "—"}</td>
                  <td>
                    <button type="button" className="btn btn-ghost btn-sm" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : a.id)} data-testid={`history-toggle-${a.assessment_version}`}>
                      {isOpen ? t("rqHide") : t("rhCompare")}
                    </button>
                  </td>
                </tr>
                {isOpen && <tr className="expand"><td colSpan={8}><Deltas a={a} prev={prev} lang={lang} t={t} /></td></tr>}
              </Fragment>
            );
          })}
        </tbody>
      </DataTable>
    </section>
  );
}
