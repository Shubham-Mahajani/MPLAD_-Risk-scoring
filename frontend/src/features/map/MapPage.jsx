import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Info, Map as MapIcon, Table2, TriangleAlert } from "lucide-react";
import { useFetch } from "../../shared/hooks";
import { useCan } from "../../app/MeContext";
import { Card, Empty, ErrorNote, PageHeader, RiskBadge, Skeleton } from "../../shared/ui";
import { formatINR, formatPercent } from "../../shared/format";
import { METRICS, columnsFor, enrich, levelOf, metricValue, pct, tileLabel } from "./mapModel";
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

function metricText(r, metric) {
  if (metric === "sanctioned") return formatINR(r.sanctioned);
  if (metric === "coverage") return `Coverage ${pct(r.coverage)}`;
  return null;
}

function Tile({ r, level, metric, selected, tabbable, onSelect, refCb }) {
  const extra = metricText(r, metric);
  return (
    <button type="button" ref={refCb} tabIndex={tabbable ? 0 : -1} aria-pressed={selected} aria-label={tileLabel(r)}
      className={`map-tile lvl-${level}${selected ? " is-selected" : ""}`} data-testid={`map-tile-${r.id}`} onClick={() => onSelect(r.id)}>
      <span className="map-tile-name">{r.name}</span>
      <span className="map-tile-line">{r.total} project{r.total === 1 ? "" : "s"}</span>
      <span className="map-tile-line">{r.hasBands ? <><strong>{r.hc}</strong> high/critical</> : "Review data n/a"}</span>
      {extra && <span className="map-tile-line">{extra}</span>}
      {r.hasBands && <BandBar bands={r.bands} />}
      {level === 0 && <span className="map-tile-flag">Not assessed</span>}
      {r.smallN && level !== 0 && <span className="map-tile-flag"><TriangleAlert size={11} aria-hidden="true" /> Small sample</span>}
    </button>
  );
}

function TileGrid({ rows, metric, selectedId, onSelect }) {
  const cols = columnsFor(rows.length);
  const refs = useRef([]);
  const [focus, setFocus] = useState(0);
  const max = useMemo(() => Math.max(0, ...rows.map((r) => metricValue(r, metric) ?? 0)), [rows, metric]);
  const move = (e, i) => {
    const last = rows.length - 1;
    const t = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + cols, ArrowUp: i - cols, Home: 0, End: last }[e.key];
    if (t === undefined) return;
    e.preventDefault();
    const next = Math.min(last, Math.max(0, t));
    setFocus(next);
    refs.current[next]?.focus();
  };
  return (
    <div className="map-grid" role="group" aria-label="District tiles. Use arrow keys to move between districts." style={{ "--cols": cols }} data-testid="map-grid">
      {rows.map((r, i) => (
        <div key={r.id} className="map-cell" onKeyDown={(e) => move(e, i)}>
          <Tile r={r} level={levelOf(metricValue(r, metric), max)} metric={metric} selected={r.id === selectedId} tabbable={i === focus}
            refCb={(el) => { refs.current[i] = el; }} onSelect={(id) => { setFocus(i); onSelect(id); }} />
        </div>
      ))}
    </div>
  );
}

function Legend({ rows, metric, anyBands }) {
  const max = Math.max(0, ...rows.map((r) => metricValue(r, metric) ?? 0));
  const fmt = (v) => (metric === "projects" ? String(Math.round(v)) : metric === "sanctioned" ? formatINR(v) : `${Math.round(v * 100)}%`);
  const m = METRICS.find((x) => x.id === metric);
  return (
    <div className="map-legend" data-testid="map-legend">
      <p className="map-legend-title">Tile fill: {m.short}. Darker means a higher value.</p>
      <ul className="map-legend-scale">
        {[1, 2, 3, 4, 5].map((l) => (
          <li key={l}><span className={`map-swatch lvl-${l}`} aria-hidden="true" />{l === 1 ? `0 to ${fmt(max / 5)}` : `up to ${fmt((max * l) / 5)}`}</li>
        ))}
        {anyBands && <li><span className="map-swatch lvl-0" aria-hidden="true" />Hatched grey: not assessed or insufficient data (not zero risk)</li>}
      </ul>
      {anyBands && <p className="map-legend-title">Band bar on each tile, left to right: Low, Medium, High, Critical.</p>}
    </div>
  );
}

function DistrictTable({ rows, selectedId, onSelect }) {
  return (
    <div className="table-wrap map-table-wrap" data-testid="map-table">
      <table className="table compact">
        <caption className="sr-only">District review priority summary</caption>
        <thead><tr><th scope="col">District</th><th scope="col" className="right">Projects</th><th scope="col" className="right">Sanctioned</th><th scope="col" className="right">High + Critical</th><th scope="col" className="right">Low / Med / High / Crit</th><th scope="col" className="right">Coverage</th><th scope="col">Note</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={r.id === selectedId ? "row-selected" : ""}>
              <th scope="row"><button type="button" className="map-linkbtn" onClick={() => onSelect(r.id)}>{r.name}</button></th>
              <td className="right num">{r.total}</td>
              <td className="right num">{formatINR(r.sanctioned)}</td>
              <td className="right num">{r.hasBands ? r.hc : "-"}</td>
              <td className="right num">{r.hasBands ? `${r.bands.LOW} / ${r.bands.MEDIUM} / ${r.bands.HIGH} / ${r.bands.CRITICAL}` : "-"}</td>
              <td className="right num">{pct(r.coverage)}</td>
              <td>{!r.hasBands ? "Review data not available to your role" : r.smallN ? "Small sample (fewer than 5 assessed)" : ""}</td>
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
  const queue = useFetch("/risk-queue", { district_id: r.id, page: 1, page_size: 5 }, { enabled: canRisk });
  const showQueue = canRisk && !queue.error;

  const projects = useFetch("/projects", { district_id: r.id, page: 1, page_size: 5 }, { enabled: !showQueue });


  const list = (showQueue ? queue.data : !projects.error ? projects.data : null) || [];
  const loading = showQueue ? queue.loading && !queue.data : projects.loading && !projects.data;
  const enc = encodeURIComponent(r.id);
  return (
    <div className="map-detail" data-testid="map-detail">
      <h2 className="map-detail-title">{r.name}</h2>
      {rank === 1 && count > 1 && <p className="map-lead" data-testid="map-top-district">{r.hasBands ? "Highest review priority" : "Largest district by projects"} of {count} districts in your scope.</p>}
      {r.hasBands && r.share != null && (
        <p className="map-why" data-testid="map-why">
          <strong>{r.hc}</strong> of {r.assessed} assessed project{r.assessed === 1 ? "" : "s"} ({pct(r.share)}) carry HIGH or CRITICAL risk signals
          {overallShare != null ? <>, compared with {pct(overallShare)} across all districts in scope</> : null}. {r.notAssessed > 0 ? `${r.notAssessed} ${r.notAssessed === 1 ? "has" : "have"} too little data to assess (unavailable, not low risk).` : "All projects are assessed."}
        </p>
      )}
      {r.smallN && <p className="map-chip" data-testid="map-small-n"><TriangleAlert size={13} aria-hidden="true" /> Small sample: fewer than 5 assessed projects, so the share is not reliable.</p>}
      <div className="map-kpis">
        <Kpi label="Projects" value={projects.meta?.total ?? r.total} />
        <Kpi label="Sanctioned" value={formatINR(r.sanctioned)} />
        <Kpi label="High + Critical" value={r.hasBands ? r.hc : "-"} hint="review items" />
        <Kpi label="Coverage" value={pct(r.coverage)} hint="projects assessed" />
      </div>
      {r.hasBands ? (
        <section aria-label="Band distribution">
          <h3 className="map-h3">Band distribution</h3>
          <BandBar bands={r.bands} className="big" />
          <ul className="map-dist">
            {BAND_SEGS.map(([k, c]) => <li key={k}><span className={`map-dot seg-${c}`} aria-hidden="true" />{k.charAt(0) + k.slice(1).toLowerCase()} <strong>{r.bands[k]}</strong></li>)}
            <li><span className="map-dot hatch" aria-hidden="true" />Not assessed <strong>{r.notAssessed}</strong></li>
          </ul>
        </section>
      ) : <p className="muted small">Review priority data is not available for your role. Project counts only.</p>}
      <section aria-label={showQueue ? "Top review-priority projects" : "Latest projects"}>
        <h3 className="map-h3">{showQueue ? "Top 5 review-priority projects" : "Latest projects"}</h3>
        {loading ? <Skeleton lines={3} /> : list.length === 0 ? <p className="muted small">None to show for this district.</p> : (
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
        {queue.error && canRisk && <p className="muted small">Risk queue unavailable right now.</p>}
      </section>
      <div className="map-actions">
        <Link className="btn btn-primary" to={`/projects?district_id=${enc}`} data-testid="map-open-projects">Open in project register <ArrowRight size={14} aria-hidden="true" /></Link>
        {canRisk && <Link className="btn btn-ghost" to={`/risk-queue?district_id=${enc}`} data-testid="map-open-queue">Open in risk queue <ArrowRight size={14} aria-hidden="true" /></Link>}
      </div>
      <p className="muted small">Review priority is a risk signal that requires verification. It is not a finding of wrongdoing.</p>
    </div>
  );
}

export default function MapPage() {
  const can = useCan();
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
  const overallShare = useMemo(() => { const as = rows.reduce((t, r) => t + r.assessed, 0); return as > 0 ? rows.reduce((t, r) => t + r.hc, 0) / as : null; }, [rows]);
  const panelRef = useRef(null);
  const select = (id) => {
    setSelectedId(id);
    if (window.matchMedia?.("(max-width: 900px)").matches) setTimeout(() => panelRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }), 0);
  };
  useEffect(() => { if (selectedId && rows.length && !rows.some((r) => r.id === selectedId)) setSelectedId(null); }, [rows, selectedId]);
  const forbidden = error?.status === 403;
  const totalAssessed = rows.reduce((s, r) => s + r.assessed, 0);

  return (
    <div className="page map-page" data-testid="map-page">
      <PageHeader kicker="Overview" title="District risk map">
        {rows.length > 1 && (
          <button type="button" className="btn btn-ghost" aria-pressed={showTable} onClick={() => setTable(!showTable)} data-testid="map-table-toggle">
            {showTable ? <><MapIcon size={14} aria-hidden="true" /> Show as map</> : <><Table2 size={14} aria-hidden="true" /> Show as table</>}
          </button>
        )}
      </PageHeader>
      <p className="muted map-intro">Districts by review priority: the share of assessed projects with HIGH or CRITICAL risk signals. Select a district for details.</p>

      {loading && !data ? <div aria-busy="true"><Skeleton lines={6} height={22} /></div>
        : forbidden ? <Empty title="You do not have access to the district summary">Ask your administrator if you need this view.</Empty>
        : error ? <><ErrorNote error={error} /><button type="button" className="btn btn-ghost" onClick={reload}>Try again</button></>
        : rows.length === 0 ? <Empty title="No districts to show">There are no projects in your scope yet, so there is nothing to map.</Empty>
        : (
          <>
            <div className="map-toolbar">
              <div className="map-seg" role="group" aria-label="Map metric" data-testid="map-metric">
                {METRICS.map((m) => {
                  const off = (m.id === "priority" || m.id === "coverage") && !anyBands;
                  return <button key={m.id} type="button" className="map-seg-btn" aria-pressed={effMetric === m.id} disabled={off} title={off ? "Not available for your role" : undefined} onClick={() => setMetric(m.id)}>{m.label}</button>;
                })}
              </div>
            </div>
            <div className="map-layout">
              <Card className="map-card" flush>
                <div className="map-stage">
                  <div className={showTable ? "map-hide-screen" : ""}>
                    <TileGrid rows={rows} metric={effMetric} selectedId={selected?.id} onSelect={select} />
                    <Legend rows={rows} metric={effMetric} anyBands={anyBands} />
                  </div>
                  <div className={showTable ? "" : "map-hide-screen"}>
                    <DistrictTable rows={rows} selectedId={selected?.id} onSelect={select} />
                  </div>
                  <p className="map-note" data-testid="map-schematic-note"><Info size={13} aria-hidden="true" /> Schematic layout — not to scale and not a boundary map.</p>
                </div>
              </Card>
              <aside className="map-panel" ref={panelRef} aria-label="Selected district details" aria-live="polite">
                {selected ? <DetailPanel key={selected.id} r={selected} canRisk={canRisk} rank={rank} count={rows.length} overallShare={overallShare} />
                  : (
                    <div className="map-detail">
                      <h2 className="map-detail-title">Select a district</h2>
                      <p className="muted">Choose a tile or a table row to see its projects and review priorities.</p>
                      <p className="muted small">{rows.length} district{rows.length === 1 ? "" : "s"}, {rows.reduce((s, r) => s + r.total, 0)} projects{anyBands && totalAssessed > 0 ? `; ${formatPercent(rows.reduce((s, r) => s + r.hc, 0) / totalAssessed, { ratio: true, digits: 0 })} of assessed projects at HIGH or CRITICAL` : ""}.</p>
                    </div>
                  )}
              </aside>
            </div>
          </>
        )}
    </div>
  );
}
