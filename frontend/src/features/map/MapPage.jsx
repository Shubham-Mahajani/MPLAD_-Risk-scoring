import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Info, Map as MapIcon, Table2, TriangleAlert } from "lucide-react";
import { useFetch } from "../../shared/hooks";
import { useCan } from "../../app/MeContext";
import { useLang } from "../../app/lang";
import { labelRiskBand } from "../../shared/constants";
import { Card, Empty, ErrorNote, PageHeader, RiskBadge, Skeleton } from "../../shared/ui";
import { formatINR, formatPercent } from "../../shared/format";
import { columnsFor, enrich, getMetrics, levelOf, metricValue, pct, tileLabel } from "./mapModel";
import "./map.css";

const BAND_SEGS = [["LOW", "low"], ["MEDIUM", "medium"], ["HIGH", "high"], ["CRITICAL", "critical"]];

function BandBar({ bands, className = "" }) {
  const tot = BAND_SEGS.reduce((s, [k]) => s + bands[k], 0);
  return (
    <span className={`map-bandbar ${className}`} aria-hidden="true">
      {tot === 0 ? <span className="map-bandbar-empty" /> : BAND_SEGS.map(([k, c]) => bands[k] > 0 && <span key={k} className={`seg-${c}`} style={{ flexGrow: bands[k] }} />)}
    </span>
  );
}

function metricText(r, metric, lang, t) {
  if (metric === "sanctioned") return formatINR(r.sanctioned, { lang });
  if (metric === "coverage") return t("mapCoverageLine", { pct: pct(r.coverage, lang) });
  return null;
}

function Tile({ r, level, metric, selected, tabbable, onSelect, refCb }) {
  const { lang, t } = useLang();
  const extra = metricText(r, metric, lang, t);
  return (
    <button type="button" ref={refCb} tabIndex={tabbable ? 0 : -1} aria-pressed={selected} aria-label={tileLabel(r, lang)}
      className={`map-tile lvl-${level}${selected ? " is-selected" : ""}`} data-testid={`map-tile-${r.id}`} onClick={() => onSelect(r.id)}>
      <span className="map-tile-name">{r.name}</span>
      <span className="map-tile-line">{t("mapProjectCount", { n: r.total, unit: t(r.total === 1 ? "mapProjectSingle" : "mapProjectPlural") })}</span>
      <span className="map-tile-line">{r.hasBands ? <><strong>{r.hc}</strong> {t("mapHighCriticalLine")}</> : t("mapReviewDataNA")}</span>
      {extra && <span className="map-tile-line">{extra}</span>}
      {r.hasBands && <BandBar bands={r.bands} />}
      {level === 0 && <span className="map-tile-flag">{labelRiskBand("NOT_ASSESSED", lang)}</span>}
      {r.smallN && level !== 0 && <span className="map-tile-flag"><TriangleAlert size={11} aria-hidden="true" /> {t("mapSmallSampleChip")}</span>}
    </button>
  );
}

function TileGrid({ rows, metric, selectedId, onSelect }) {
  const { t } = useLang();
  const cols = columnsFor(rows.length);
  const refs = useRef([]);
  const [focus, setFocus] = useState(0);
  const max = useMemo(() => Math.max(0, ...rows.map((r) => metricValue(r, metric) ?? 0)), [rows, metric]);
  const move = (e, i) => {
    const last = rows.length - 1;
    const tKey = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + cols, ArrowUp: i - cols, Home: 0, End: last }[e.key];
    if (tKey === undefined) return;
    e.preventDefault();
    const next = Math.min(last, Math.max(0, tKey));
    setFocus(next);
    refs.current[next]?.focus();
  };
  return (
    <div className="map-grid" role="group" aria-label={t("mapTilesAria")} style={{ "--cols": cols }} data-testid="map-grid">
      {rows.map((r, i) => (
        <div key={r.id} className="map-cell" onKeyDown={(e) => move(e, i)}>
          <Tile r={r} level={levelOf(metricValue(r, metric), max)} metric={metric} selected={r.id === selectedId} tabbable={i === focus}
            refCb={(el) => { refs.current[i] = el; }} onSelect={(id) => { setFocus(i); onSelect(id); }} />
        </div>
      ))}
    </div>
  );
}

function Legend({ rows, metric, anyBands, metrics }) {
  const { lang, t } = useLang();
  const max = Math.max(0, ...rows.map((r) => metricValue(r, metric) ?? 0));
  const fmt = (v) => (metric === "projects" ? String(Math.round(v)) : metric === "sanctioned" ? formatINR(v, { lang }) : `${Math.round(v * 100)}%`);
  const m = metrics.find((x) => x.id === metric);
  return (
    <div className="map-legend" data-testid="map-legend">
      <p className="map-legend-title">{t("mapLegendTitle", { short: m.short })}</p>
      <ul className="map-legend-scale">
        {[1, 2, 3, 4, 5].map((l) => (
          <li key={l}><span className={`map-swatch lvl-${l}`} aria-hidden="true" />{l === 1 ? t("mapLegendZeroTo", { val: fmt(max / 5) }) : t("mapLegendUpTo", { val: fmt((max * l) / 5) })}</li>
        ))}
        {anyBands && <li><span className="map-swatch lvl-0" aria-hidden="true" />{t("mapLegendHatched")}</li>}
      </ul>
      {anyBands && <p className="map-legend-title">{t("mapLegendBands")}</p>}
    </div>
  );
}

function DistrictTable({ rows, selectedId, onSelect }) {
  const { lang, t } = useLang();
  return (
    <div className="table-wrap map-table-wrap" data-testid="map-table">
      <table className="table compact">
        <caption className="sr-only">{t("mapTableCaption")}</caption>
        <thead><tr><th scope="col">{t("dashDistrictLabel")}</th><th scope="col" className="right">{t("dashColProjects")}</th><th scope="col" className="right">{t("dashColSanctioned")}</th><th scope="col" className="right">{t("mapColHighCrit")}</th><th scope="col" className="right">{t("mapColMix")}</th><th scope="col" className="right">{t("mapColCoverage")}</th><th scope="col">{t("mapColNote")}</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={r.id === selectedId ? "row-selected" : ""}>
              <th scope="row"><button type="button" className="map-linkbtn" onClick={() => onSelect(r.id)}>{r.name}</button></th>
              <td className="right num">{r.total}</td>
              <td className="right num">{formatINR(r.sanctioned, { lang })}</td>
              <td className="right num">{r.hasBands ? r.hc : "-"}</td>
              <td className="right num">{r.hasBands ? `${r.bands.LOW} / ${r.bands.MEDIUM} / ${r.bands.HIGH} / ${r.bands.CRITICAL}` : "-"}</td>
              <td className="right num">{pct(r.coverage, lang)}</td>
              <td><span className="cell-text-2">{!r.hasBands ? t("mapTableNoRole") : r.smallN ? t("mapTableSmallSample") : ""}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Kpi({ label, value, hint }) {
  return <div className="map-kpi"><span className="map-kpi-label">{label}</span><strong className="map-kpi-value">{value}</strong>{hint && <span className="map-kpi-hint">{hint}</span>}</div>;
}

function DetailPanel({ r, canRisk, rank, count, overallShare }) {
  const { lang, t } = useLang();
  const queue = useFetch("/risk-queue", { district_id: r.id, page: 1, page_size: 5 }, { enabled: canRisk });
  const showQueue = canRisk && !queue.error;
  const projects = useFetch("/projects", { district_id: r.id, page: 1, page_size: 5 }, { enabled: !showQueue });

  const list = (showQueue ? queue.data : !projects.error ? projects.data : null) || [];
  const loading = showQueue ? queue.loading && !queue.data : projects.loading && !projects.data;
  const enc = encodeURIComponent(r.id);
  const projUnit = t(r.assessed === 1 ? "mapProjectSingle" : "mapProjectPlural");

  return (
    <div className="map-detail" data-testid="map-detail">
      <h2 className="map-detail-title">{r.name}</h2>
      {rank === 1 && count > 1 && <p className="map-lead" data-testid="map-top-district">{r.hasBands ? t("mapDetailTopPriority") : t("mapDetailLargest")} {t("mapDetailOfCount", { count })}</p>}
      {r.hasBands && r.share != null && (
        <p className="map-why" data-testid="map-why">
          <strong>{r.hc}</strong> {t("mapDetailWhyPart1", { assessed: r.assessed, proj: projUnit, pct: pct(r.share, lang) })}
          {overallShare != null ? t("mapDetailWhyCompared", { pct: pct(overallShare, lang) }) : null}.{" "}
          {r.notAssessed > 0
            ? t(r.notAssessed === 1 ? "mapDetailNotAssessedOne" : "mapDetailNotAssessedMany", { n: r.notAssessed })
            : t("mapDetailAllAssessed")}
        </p>
      )}
      {r.smallN && <p className="map-chip" data-testid="map-small-n"><TriangleAlert size={13} aria-hidden="true" /> {t("mapDetailSmallSampleWarn")}</p>}
      <div className="map-kpis">
        <Kpi label={t("dashColProjects")} value={projects.meta?.total ?? r.total} />
        <Kpi label={t("dashColSanctioned")} value={formatINR(r.sanctioned, { lang })} />
        <Kpi label={t("mapColHighCrit")} value={r.hasBands ? r.hc : "-"} hint={t("mapDetailReviewItems")} />
        <Kpi label={t("mapColCoverage")} value={pct(r.coverage, lang)} hint={t("mapDetailAssessedHint")} />
      </div>
      {r.hasBands ? (
        <section aria-label={t("mapDetailBandDist")}>
          <h3 className="map-h3">{t("mapDetailBandDist")}</h3>
          <BandBar bands={r.bands} className="big" />
          <ul className="map-dist">
            {BAND_SEGS.map(([k, c]) => <li key={k}><span className={`map-dot seg-${c}`} aria-hidden="true" />{labelRiskBand(k, lang)} <strong>{r.bands[k]}</strong></li>)}
            <li><span className="map-dot hatch" aria-hidden="true" />{labelRiskBand("NOT_ASSESSED", lang)} <strong>{r.notAssessed}</strong></li>
          </ul>
        </section>
      ) : <p className="muted small">{t("mapDetailCountsOnly")}</p>}
      <section aria-label={showQueue ? t("mapDetailTop5") : t("mapDetailLatest")}>
        <h3 className="map-h3">{showQueue ? t("mapDetailTop5") : t("mapDetailLatest")}</h3>
        {loading ? <Skeleton lines={3} /> : list.length === 0 ? <p className="muted small">{t("mapDetailNone")}</p> : (
          <ol className="map-top">
            {list.map((it) => {
              const id = showQueue ? it.project_id || it.project?.id : it.id;
              const title = showQueue ? it.project?.title : it.title;
              return (
                <li key={it.id || id}>
                  <Link to={`/projects/${id}`}>{title || id}</Link>
                  {showQueue && it.project?.source_project_id && <span className="map-top-id mono small muted"> {it.project.source_project_id}{it.project.category ? ` · ${it.project.category}` : ""}</span>}
                  {showQueue && <span className="map-top-meta"><RiskBadge band={it.risk_band} />{it.overall_risk_score != null && <span className="num small">{Number(it.overall_risk_score).toFixed(1)}</span>}</span>}
                </li>
              );
            })}
          </ol>
        )}
        {queue.error && canRisk && <p className="muted small">{t("mapDetailQueueDown")}</p>}
      </section>
      <div className="map-actions">
        <Link className="btn btn-primary" to={`/projects?district_id=${enc}`} data-testid="map-open-projects">{t("mapOpenProjects")} <ArrowRight size={14} aria-hidden="true" /></Link>
        {canRisk && <Link className="btn btn-ghost" to={`/risk-queue?district_id=${enc}`} data-testid="map-open-queue">{t("mapOpenQueue")} <ArrowRight size={14} aria-hidden="true" /></Link>}
      </div>
      <p className="muted small">{t("mapDetailFoot")}</p>
    </div>
  );
}

export default function MapPage() {
  const can = useCan();
  const { lang, t } = useLang();
  const canRisk = can("risk.view");
  const { data, loading, error, reload } = useFetch("/dashboard/summary", {});
  const rows = useMemo(() => (data?.districts || []).map(enrich).sort((a, b) => a.name.localeCompare(b.name)), [data]);
  const [metric, setMetric] = useState("priority");
  const [selectedId, setSelectedId] = useState(null);
  const [table, setTable] = useState(null);
  const anyBands = rows.some((r) => r.hasBands);
  const effMetric = (metric === "priority" || metric === "coverage") && rows.length && !anyBands ? "projects" : metric;
  const showTable = table ?? rows.length <= 1;
  const ranked = useMemo(() => [...rows].sort((a, b) => (anyBands ? b.hc - a.hc || (b.share ?? -1) - (a.share ?? -1) : 0) || b.total - a.total || a.name.localeCompare(b.name)), [rows, anyBands]);
  const selected = rows.find((r) => r.id === selectedId) || ranked[0] || null;
  const rank = selected ? ranked.findIndex((r) => r.id === selected.id) + 1 : 0;
  const overallShare = useMemo(() => { const as = rows.reduce((sum, r) => sum + r.assessed, 0); return as > 0 ? rows.reduce((sum, r) => sum + r.hc, 0) / as : null; }, [rows]);
  const panelRef = useRef(null);
  const select = (id) => {
    setSelectedId(id);
    if (window.matchMedia?.("(max-width: 900px)").matches) setTimeout(() => panelRef.current?.scrollIntoView({ block: "start", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }), 0);
  };
  useEffect(() => { if (selectedId && rows.length && !rows.some((r) => r.id === selectedId)) setSelectedId(null); }, [rows, selectedId]);
  const forbidden = error?.status === 403;
  const totalAssessed = rows.reduce((s, r) => s + r.assessed, 0);
  const metrics = useMemo(() => getMetrics(lang), [lang]);

  return (
    <div className="page map-page" data-testid="map-page">
      <PageHeader kicker={t("overview")} title={t("mapTitle")}>
        {rows.length > 1 && (
          <button type="button" className="btn btn-ghost" aria-pressed={showTable} onClick={() => setTable(!showTable)} data-testid="map-table-toggle">
            {showTable ? <><MapIcon size={14} aria-hidden="true" /> {t("mapShowAsMap")}</> : <><Table2 size={14} aria-hidden="true" /> {t("mapShowAsTable")}</>}
          </button>
        )}
      </PageHeader>
      <p className="muted map-intro">{t("mapIntro")}</p>

      {loading && !data ? <div aria-busy="true"><Skeleton lines={6} height={22} /></div>
        : forbidden ? <Empty title={t("mapForbiddenTitle")}>{t("mapForbiddenBody")}</Empty>
        : error ? <><ErrorNote error={error} /><button type="button" className="btn btn-ghost" onClick={reload}>{t("gateTryAgain")}</button></>
        : rows.length === 0 ? <Empty title={t("mapEmptyTitle")}>{t("mapEmptyBody")}</Empty>
        : (
          <>
            <div className="map-toolbar">
              <div className="map-seg" role="group" aria-label={t("mapMetricAria")} data-testid="map-metric">
                {metrics.map((m) => {
                  const off = (m.id === "priority" || m.id === "coverage") && !anyBands;
                  return <button key={m.id} type="button" className="map-seg-btn" aria-pressed={effMetric === m.id} disabled={off} title={off ? t("mapMetricOffTitle") : undefined} onClick={() => setMetric(m.id)}>{m.label}</button>;
                })}
              </div>
            </div>
            <div className="map-layout">
              <Card className="map-card" flush>
                <div className="map-stage">
                  <div className={showTable ? "map-hide-screen" : ""}>
                    <TileGrid rows={rows} metric={effMetric} selectedId={selected?.id} onSelect={select} />
                    <Legend rows={rows} metric={effMetric} anyBands={anyBands} metrics={metrics} />
                  </div>
                  <div className={showTable ? "" : "map-hide-screen"}>
                    <DistrictTable rows={rows} selectedId={selected?.id} onSelect={select} />
                  </div>
                  <p className="map-note" data-testid="map-schematic-note"><Info size={13} aria-hidden="true" /> {t("mapSchematicNote")}</p>
                </div>
              </Card>
              <aside className="map-panel" ref={panelRef} aria-label={t("mapSelectedDistrictAria")}>
                {selected ? <DetailPanel key={selected.id} r={selected} canRisk={canRisk} rank={rank} count={rows.length} overallShare={overallShare} />
                  : (
                    <div className="map-detail">
                      <h2 className="map-detail-title">{t("mapSelectDistrictTitle")}</h2>
                      <p className="muted">{t("mapSelectDistrictBody")}</p>
                      <p className="muted small">
                        {t("mapSelectSummary", {
                          districts: rows.length,
                          dUnit: t(rows.length === 1 ? "dashDistrictSingle" : "dashDistrictPlural"),
                          projects: rows.reduce((s, r) => s + r.total, 0),
                          pUnit: t(rows.reduce((s, r) => s + r.total, 0) === 1 ? "mapProjectSingle" : "mapProjectPlural"),
                        })}
                        {anyBands && totalAssessed > 0 ? t("mapSelectSummaryAssess", { pct: formatPercent(rows.reduce((s, r) => s + r.hc, 0) / totalAssessed, { ratio: true, digits: 0 }) }) : ""}.
                      </p>
                    </div>
                  )}
              </aside>
            </div>
          </>
        )}
    </div>
  );
}
