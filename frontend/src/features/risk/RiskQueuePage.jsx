import { Fragment, memo, useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronRight, Play, Settings2 } from "lucide-react";
import { errorMessage, useApi } from "../../shared/api";
import { invalidate, useFetch, usePrefetch, useUrlFilters } from "../../shared/hooks";
import {
  Badge, DataTable, Empty, ErrorNote, FilterBar, FormField, PageHeader, Pager, RiskBadge, Select, Skeleton, TopProgress, formatDateTime, humanize, useToast,
} from "../../shared/ui";
import { useCan } from "../../app/MeContext";
import CoveragePips from "./CoveragePips";
import ConfigPanel from "./ConfigPanel";
import "./panel.css";
import "./queue.css";

const BANDS = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "NOT_ASSESSED"];
const BAND_LABEL = { CRITICAL: "Critical", HIGH: "High", MEDIUM: "Medium", LOW: "Low", NOT_ASSESSED: "Not assessed" };
const SIGNALS = [
  ["COST_OUTLIER", "Cost outlier"], ["PAYMENT_PROGRESS_GAP", "Payment vs progress"],
  ["DUPLICATE_SCOPE", "Duplicate scope"], ["CONTRACTOR_CONCENTRATION", "Contractor concentration"],
];
const signalLabel = (t) => (SIGNALS.find(([k]) => k === t) || [])[1] || humanize(t);
const pct = (v) => (v === null || v === undefined ? "—" : `${Math.round(Number(v) * 100)}%`);

function Score({ item }) {
  const v = item.overall_risk_score;
  if (v === null || v === undefined) return <span className="muted small">Unavailable (low coverage)</span>;
  const partial = item.status === "INSUFFICIENT_DATA" || item.risk_band === "NOT_ASSESSED";
  const n = Number(v);
  return (
    <span className={partial ? "rq-partial" : undefined} title={`${n.toFixed(1)} / 100`}>
      <span className="scorewrap">
        <span className="scorebar"><span className="scorebar-fill" style={{ width: `${Math.max(0, Math.min(100, n))}%` }} /></span>
        <span className="num small">{n.toFixed(1)}</span>
      </span>
      {partial && <span className="rq-partial-label" data-testid="partial-score-label">Partial (below min coverage)</span>}
    </span>
  );
}

const QueueRow = memo(function QueueRow({ item, rank, open, onToggle, onPrefetch }) {
  const p = item.project;
  const toggle = () => onToggle(item.id);
  const detailId = `queue-detail-${item.id}`;
  return (
    <Fragment>
      <tr className="clickable" onClick={toggle} data-testid={`queue-row-${p.source_project_id}`}>
        <td className="right num">
          <button type="button" className="rq-toggle" aria-expanded={open} aria-controls={open ? detailId : undefined}
            aria-label={`${open ? "Hide" : "Show"} detector breakdown for ${p.title}`}
            onClick={(e) => { e.stopPropagation(); toggle(); }} data-testid={`queue-toggle-${p.source_project_id}`}>
            {open ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
          </button>
          <span className="rq-rank">{rank}</span>
        </td>
        <td>
          <Link to={`/projects/${item.project_id}`} className="row-link" onClick={(e) => e.stopPropagation()} onMouseEnter={() => onPrefetch(item.project_id)} onFocus={() => onPrefetch(item.project_id)} data-testid={`queue-project-link-${p.source_project_id}`}>{p.title}</Link>
          <div className="small muted" title={`Assessed ${formatDateTime(item.assessed_at)}`}><span className="mono">{p.source_project_id}</span>{p.category ? ` · ${humanize(p.category)}` : ""}</div>
        </td>
        <td className="rq-c-district">{p.district_name}</td>
        <td><RiskBadge band={item.risk_band} /><div className="small muted">{item.review_priority}</div></td>
        <td><Score item={item} /></td>
        <td><CoveragePips compact detectors={item.detectors} coverage={item.coverage_score} completeness={item.data_completeness?.score} partial={item.status === "INSUFFICIENT_DATA" || item.risk_band === "NOT_ASSESSED"} />
          <div className="small muted num">{pct(item.coverage_score)} / {pct(item.data_completeness?.score)}</div></td>
        <td>
          {item.triggered_signals.length
            ? <span className="rq-chips" title={item.triggered_signals.map(signalLabel).join(", ")}>
                {item.triggered_signals.slice(0, 2).map((s) => <Badge key={s} tone="warn">{signalLabel(s)}</Badge>)}
                {item.triggered_signals.length > 2 && <Badge tone="muted" testId={`more-signals-${p.source_project_id}`}>+{item.triggered_signals.length - 2}</Badge>}
              </span>
            : <span className="muted small">None above medium</span>}
        </td>
      </tr>
      {open && (
        <tr className="expand" id={detailId}><td colSpan={7}>
          <div className="rq-detail" data-testid="queue-row-detail">
            {item.detectors.map((d) => (
              <div className="rq-detail-row" key={d.detector_type} data-testid={`detector-${d.detector_type}`}>
                <strong>{signalLabel(d.detector_type)}{item.weights?.[d.detector_type] != null ? <span className="muted small"> · weight {item.weights[d.detector_type]}%</span> : null}</strong>
                <span>{d.available && d.normalised_score != null ? <>{Number(d.normalised_score).toFixed(1)} <span className="muted small">{humanize(d.severity)}</span></> : <Badge tone="muted">Unavailable</Badge>}</span>
                <span className="small">{d.reason}</span>
              </div>
            ))}
          </div>
          {item.limitations.length > 0 && <ul className="caveats small" data-testid="queue-limitations">{item.limitations.map((l, i) => <li key={`${i}-${l}`}>{l}</li>)}</ul>}
          <p className="small muted">Risk signals for human review only; each needs verification before any conclusion.</p>
        </td></tr>
      )}
    </Fragment>
  );
});

export default function RiskQueuePage() {
  const api = useApi();
  const can = useCan();
  const toast = useToast();
  const [mobile] = useState(() => typeof window !== "undefined" && window.matchMedia && window.matchMedia("(max-width: 640px)").matches);
  const [f, setF] = useUrlFilters({ band: "", district_id: "", signal: "", page: 1 });
  const { band, district_id: districtId, signal, page } = f;
  const [open, setOpen] = useState(null);
  const [running, setRunning] = useState(false);
  const [runInfo, setRunInfo] = useState(null);
  const [runError, setRunError] = useState(null);
  const [cfgOpen, setCfgOpen] = useState(false);
  const prefetch = usePrefetch();
  const onPrefetch = useCallback((id) => prefetch(`/projects/${id}`), [prefetch]);
  const onToggle = useCallback((id) => setOpen((o) => (o === id ? null : id)), []);

  const canView = can("risk.view");
  const canRun = can("risk.run");
  const canCfg = can("risk.view_config");

  const jur = useFetch("/jurisdictions", { jurisdiction_type: "DISTRICT" }, { enabled: canView || canCfg });
  const districts = useMemo(() => jur.data || [], [jur.data]);

  const q = useFetch("/risk-queue", { page, page_size: mobile ? 10 : 25, district_id: districtId, risk_band: band }, { enabled: canView });
  const result = useMemo(() => (q.data ? { data: q.data, meta: q.meta } : null), [q.data, q.meta]);
  const error = runError || q.error;

  // Band counts: one dashboard/summary call (same scope + latest-assessment rules, and already cached by the
  // dashboard page) for CRITICAL..LOW, one tiny queue call for NOT_ASSESSED (the dashboard folds never-assessed
  // projects into that bucket, the queue does not). Per-band queue calls are only a fallback if the summary is unavailable.
  // Band counts come directly in meta.band_counts from /risk-queue (single round-trip).
  // Legacy fallback only runs if a mock/older server omits meta.band_counts.
  const needLegacyCounts = canView && q.data != null && !q.meta?.band_counts;
  const dash = useFetch("/dashboard/summary", { district_id: districtId }, { enabled: needLegacyCounts });
  const fb = needLegacyCounts && !!dash.error;
  const naQ = useFetch("/risk-queue", { page: 1, page_size: 1, risk_band: "NOT_ASSESSED", district_id: districtId }, { enabled: needLegacyCounts });
  const fbCrit = useFetch("/risk-queue", { page: 1, page_size: 1, risk_band: "CRITICAL", district_id: districtId }, { enabled: fb });
  const fbHigh = useFetch("/risk-queue", { page: 1, page_size: 1, risk_band: "HIGH", district_id: districtId }, { enabled: fb });
  const fbMed = useFetch("/risk-queue", { page: 1, page_size: 1, risk_band: "MEDIUM", district_id: districtId }, { enabled: fb });
  const fbLow = useFetch("/risk-queue", { page: 1, page_size: 1, risk_band: "LOW", district_id: districtId }, { enabled: fb });
  const counts = useMemo(() => {
    if (q.meta?.band_counts) return q.meta.band_counts;
    const na = naQ.meta?.total;
    if (na == null) return null;
    if (dash.data?.risk_bands && Object.keys(dash.data.risk_bands).length) {
      const rb = dash.data.risk_bands;
      return { CRITICAL: rb.CRITICAL || 0, HIGH: rb.HIGH || 0, MEDIUM: rb.MEDIUM || 0, LOW: rb.LOW || 0, NOT_ASSESSED: na };
    }
    const t = [fbCrit, fbHigh, fbMed, fbLow].map((x) => x.meta?.total);
    if (fb && t.every((x) => x != null)) return { CRITICAL: t[0], HIGH: t[1], MEDIUM: t[2], LOW: t[3], NOT_ASSESSED: na };
    return null;
  }, [q.meta, dash.data, naQ.meta, fb, fbCrit.meta, fbHigh.meta, fbMed.meta, fbLow.meta]);

  const run = async () => {
    setRunning(true); setRunError(null);
    try {
      // Backend scopes the run to the caller's permitted active projects; no district parameter exists.
      const r = await api.post("/risk-assessments", {});
      const info = r.data.data;
      setRunInfo(info);
      toast.success(`Analysis complete: ${info.assessed} projects assessed`);
      invalidate("/risk-queue"); invalidate("/dashboard"); invalidate("/projects");
    } catch (e) {
      const err = errorMessage(e);
      setRunError(err);
      toast.error(err.message);
    } finally { setRunning(false); }
  };

  if (!canView && !canRun) return <div className="page"><Empty title="Your role does not include the risk queue" testId="risk-forbidden" /></div>;

  const rows = result ? result.data.filter((it) => !signal || it.triggered_signals.includes(signal)) : [];
  const setBand = (b) => { setF({ band: b }); setOpen(null); };
  const totalAll = counts ? BANDS.reduce((a, b) => a + (counts[b] || 0), 0) : null;
  const emptyNoFilter = result && result.meta.total === 0 && !band && !districtId;

  return (
    <div className="page" data-testid="risk-queue-page">
      <PageHeader kicker="Human review queue" title="Projects ranked by review priority">
        {can("risk.view_config") && (
          <button className="btn btn-ghost" onClick={() => setCfgOpen(true)} data-testid="open-config-btn"><Settings2 size={14} /> Config &amp; benchmarks</button>
        )}
        {canRun && (
          <button className="btn btn-primary" onClick={run} disabled={running} data-testid="run-analysis-btn"><Play size={14} /> {running ? "Running analysis…" : "Run analysis"}</button>
        )}
      </PageHeader>

      {canView && (
        <p className="notice" data-testid="queue-disclaimer">For auditor review only. Review priority ranks what to look at first; these are risk signals requiring verification, not probabilities, findings or grounds for action. Benchmarks and data are synthetic.</p>
      )}
      <div aria-live="polite">
        {running && <p className="notice" data-testid="run-progress">Running analysis across the projects in your scope. This can take a moment.</p>}
        {runInfo && !running && (
          <p className="notice ok rq-run-summary" data-testid="run-result-note">
            Assessed {runInfo.assessed} projects with configuration {runInfo.scoring_config_version}.
          </p>
        )}
      </div>
      <ErrorNote error={error} />
      <TopProgress active={q.isValidating && !!result} />

      {!canView && <Empty title="Analysis can be run, but the queue view is not part of your role" testId="queue-no-view" />}

      {canView && (
        <>
          <div className="rq-strip" data-testid="queue-summary">
            <button type="button" className="rq-chip" aria-pressed={band === ""} onClick={() => setBand("")} data-testid="summary-all">
              <span className="rq-chip-count">{totalAll ?? "—"}</span><span className="rq-chip-label">All assessed</span>
            </button>
            {BANDS.map((b) => (
              <button type="button" key={b} className="rq-chip" aria-pressed={band === b} onClick={() => setBand(band === b ? "" : b)} data-testid={`summary-${b}`}>
                <span className="rq-chip-count">{counts ? counts[b] : "—"}</span>
                <span className="rq-chip-label"><RiskBadge band={b} /></span>
              </button>
            ))}
          </div>

          <FilterBar testId="queue-filters">
            <FormField label="Priority band">
              {(p) => <Select {...p} value={band} onChange={(e) => setBand(e.target.value)} data-testid="queue-band-filter"
                placeholder="All priorities" options={BANDS.map((b) => ({ value: b, label: BAND_LABEL[b] }))} />}
            </FormField>
            {districts.length > 0 && (
              <FormField label="District">
                {(p) => <Select {...p} value={districtId} onChange={(e) => { setF({ district_id: e.target.value }); setOpen(null); }} data-testid="queue-district-filter"
                  placeholder="All districts in scope" options={districts.map((d) => ({ value: d.id, label: d.name }))} />}
              </FormField>
            )}
            <FormField label="Signal" hint="Filters rows on this page">
              {(p) => <Select {...p} value={signal} onChange={(e) => setF({ signal: e.target.value, page })} data-testid="queue-signal-filter"
                placeholder="Any signal" options={SIGNALS.map(([value, label]) => ({ value, label }))} />}
            </FormField>
          </FilterBar>

          {!result && !error && <Skeleton lines={6} height={44} testId="queue-loading" />}
          {emptyNoFilter && (
            <Empty title="No assessments yet" testId="queue-empty">
              {canRun
                ? "Click Run analysis to create the first assessments for the projects in your scope."
                : "No risk assessments are available for the projects in your scope yet. They will appear here once an analysis has been run."}
            </Empty>
          )}
          {result && result.meta.total === 0 && !emptyNoFilter && <Empty title="No projects match these filters" testId="queue-no-match">Try a different band or district.</Empty>}
          {result && result.meta.total > 0 && rows.length === 0 && <Empty title="No projects on this page show that signal" testId="queue-no-signal-match">Choose another signal or move to another page.</Empty>}
          {rows.length > 0 && (
            <DataTable className="rq-table" caption="Risk review queue" testId="risk-queue-table">
              <thead><tr>
                <th className="right">#</th><th>Project</th><th>District</th><th>Band / priority</th><th>Score</th>
                <th title="Weighted coverage / data completeness">Coverage / compl.</th><th>Triggered signals</th>
              </tr></thead>
              <tbody>
                {rows.map((it, i) => (
                  <QueueRow key={it.id} item={it} rank={(result.meta.page - 1) * result.meta.page_size + i + 1}
                    open={open === it.id} onToggle={onToggle} onPrefetch={onPrefetch} />
                ))}
              </tbody>
            </DataTable>
          )}
          {result && <Pager meta={result.meta} onPage={(p) => { setF({ page: p }); setOpen(null); }} />}
        </>
      )}

      <ConfigPanel open={cfgOpen} onClose={() => setCfgOpen(false)} districts={districts} />
    </div>
  );
}
