import { Fragment, memo, useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronRight, Play, Settings2 } from "lucide-react";
import { errorMessage, useApi } from "../../shared/api";
import { invalidate, useFetch, usePrefetch, useUrlFilters } from "../../shared/hooks";
import {
  Badge, DataTable, Empty, ErrorNote, FilterBar, FormField, PageHeader, Pager, RiskBadge, Select, Skeleton, TopProgress, formatDateTime, humanize, useToast,
} from "../../shared/ui";
import { useCan } from "../../app/MeContext";
import { useLang } from "../../app/lang";
import { labelReviewPriority, labelRiskBand } from "../../shared/constants";
import CoveragePips from "./CoveragePips";
import ConfigPanel from "./ConfigPanel";
import CreateInvestigationButton from "../investigations/CreateInvestigationButton";
import ExportQueueButton from "../reports/ExportQueueButton";
import "./panel.css";
import "./queue.css";

const BANDS = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "NOT_ASSESSED"];
const SIGNAL_KEYS = [
  ["COST_OUTLIER", "rqSigCostOutlier"],
  ["PAYMENT_PROGRESS_GAP", "rqSigPayGap"],
  ["DUPLICATE_SCOPE", "rqSigDupScope"],
  ["CONTRACTOR_CONCENTRATION", "rqSigConcentration"],
];
const pct = (v) => (v === null || v === undefined ? "—" : `${Math.round(Number(v) * 100)}%`);

function Score({ item, t }) {
  const v = item.overall_risk_score;
  if (v === null || v === undefined) return <span className="muted small">{t("rqScoreUnavailableCov")}</span>;
  const partial = item.status === "INSUFFICIENT_DATA" || item.risk_band === "NOT_ASSESSED";
  const n = Number(v);
  return (
    <span className={`rq-score${partial ? " rq-partial" : ""}`} title={`${n.toFixed(1)} / 100`}>
      <span className="scorewrap">
        <span className="num rq-score-num">{n.toFixed(1)}</span>
        <span className="scorebar"><span className="scorebar-fill" style={{ width: `${Math.max(0, Math.min(100, n))}%` }} /></span>
      </span>
      {partial && <span className="rq-partial-label" data-testid="partial-score-label">{t("riskPartialScore")}</span>}
    </span>
  );
}

// number of visible table columns (CSS hides Signals < 1366px, District + Coverage < 768px)
function useColCount() {
  const calc = () => (typeof window === "undefined" ? 7 : window.innerWidth >= 1366 ? 7 : window.innerWidth >= 768 ? 6 : 4);
  const [n, setN] = useState(calc);
  useEffect(() => {
    const on = () => setN(calc());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return n;
}

const QueueRow = memo(function QueueRow({ item, rank, open, onToggle, onPrefetch, signalLabel, lang, t, cols }) {
  const p = item.project;
  const toggle = () => onToggle(item.id);
  const detailId = `queue-detail-${item.id}`;
  const canInvestigate = useCan()("investigation.create");
  return (
    <Fragment>
      <tr className={`clickable rq-row${open ? " is-open" : ""}`} onClick={toggle} data-testid={`queue-row-${p.source_project_id}`}>
        <td className="rq-c-rank">
          <span className="rq-rankcell">
            <button type="button" className="rq-toggle" aria-expanded={open} aria-controls={open ? detailId : undefined}
              aria-label={t("rqToggleAria", { action: t(open ? "rqHide" : "rqShow"), title: p.title })}
              onClick={(e) => { e.stopPropagation(); toggle(); }} data-testid={`queue-toggle-${p.source_project_id}`}>
              {open ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
            </button>
            <span className="rq-rank num">{rank}</span>
          </span>
        </td>
        <td className="rq-c-project">
          <Link to={`/projects/${item.project_id}`} className="row-link rq-title" title={p.title} onClick={(e) => e.stopPropagation()} onMouseEnter={() => onPrefetch(item.project_id)} onFocus={() => onPrefetch(item.project_id)} data-testid={`queue-project-link-${p.source_project_id}`}>{p.title}</Link>
          <div className="small muted rq-meta" title={t("rqAssessedTitle", { when: formatDateTime(item.assessed_at) })}><span className="mono">{p.source_project_id}</span>{p.category ? ` · ${humanize(p.category)}` : ""}<span className="rq-meta-dist">{` · ${p.district_name}`}</span></div>
        </td>
        <td className="rq-c-district" title={p.district_name}>{p.district_name}</td>
        <td className="rq-c-band"><RiskBadge band={item.risk_band} /><div className="small muted rq-prio">{labelReviewPriority(item.risk_band, lang) || item.review_priority}</div></td>
        <td className="rq-c-score"><Score item={item} t={t} /></td>
        <td className="rq-c-cov"><CoveragePips compact detectors={item.detectors} coverage={item.coverage_score} completeness={item.data_completeness?.score} partial={item.status === "INSUFFICIENT_DATA" || item.risk_band === "NOT_ASSESSED"} />
          <div className="small muted num rq-cov-text">{pct(item.coverage_score)} / {pct(item.data_completeness?.score)}</div></td>
        <td className="rq-c-signals">
          {item.triggered_signals.length
            ? <span className="rq-chips" title={item.triggered_signals.map(signalLabel).join(", ")}>
                {item.triggered_signals.slice(0, 2).map((s) => <Badge key={s} tone="warn">{signalLabel(s)}</Badge>)}
                {item.triggered_signals.length > 2 && <Badge tone="muted" testId={`more-signals-${p.source_project_id}`}>+{item.triggered_signals.length - 2}</Badge>}
              </span>
            : <span className="muted small">{t("rqNoneAboveMedium")}</span>}
        </td>
      </tr>
      {open && (
        <tr className="expand rq-expand" id={detailId}><td colSpan={cols}>
          {item.triggered_signals.length > 0 && (
            <div className="rq-detail-signals" aria-label={item.triggered_signals.map(signalLabel).join(", ")}>
              {item.triggered_signals.map((s) => <Badge key={s} tone="warn">{signalLabel(s)}</Badge>)}
            </div>
          )}
          <div className="rq-detail" data-testid="queue-row-detail">
            {item.detectors.map((d) => (
              <div className="rq-detail-row" key={d.detector_type} data-testid={`detector-${d.detector_type}`}>
                <strong>{signalLabel(d.detector_type)}{item.weights?.[d.detector_type] != null ? <span className="muted small">{t("rqWeightPct", { w: item.weights[d.detector_type] })}</span> : null}</strong>
                <span>{d.available && d.normalised_score != null ? <>{Number(d.normalised_score).toFixed(1)} <span className="muted small">{labelRiskBand(d.severity, lang)}</span></> : <Badge tone="muted">{t("commonUnavailable")}</Badge>}</span>
                <span className="small">{d.reason}</span>
              </div>
            ))}
          </div>
          {item.limitations.length > 0 && <ul className="caveats small" data-testid="queue-limitations">{item.limitations.map((l, i) => <li key={`${i}-${l}`}>{l}</li>)}</ul>}
          <p className="small muted">{t("rqRowGuardrail")}</p>
          {canInvestigate && <CreateInvestigationButton projectId={item.project_id} assessmentId={item.id} onCreated={() => { invalidate("/investigations"); invalidate("/dashboard"); }} />}
        </td></tr>
      )}
    </Fragment>
  );
});

export default function RiskQueuePage() {
  const api = useApi();
  const can = useCan();
  const { lang, t } = useLang();
  const toast = useToast();
  const [mobile] = useState(() => typeof window !== "undefined" && window.matchMedia && window.matchMedia("(max-width: 640px)").matches);
  const [f, setF] = useUrlFilters({ band: "", district_id: "", signal: "", page: 1 });
  const { band, district_id: districtId, signal, page } = f;
  const [open, setOpen] = useState(null);
  const [running, setRunning] = useState(false);
  const [runInfo, setRunInfo] = useState(null);
  const [runError, setRunError] = useState(null);
  const [cfgOpen, setCfgOpen] = useState(false);
  const cols = useColCount();
  const prefetch = usePrefetch();
  const onPrefetch = useCallback((id) => prefetch(`/projects/${id}`), [prefetch]);
  const onToggle = useCallback((id) => setOpen((o) => (o === id ? null : id)), []);

  const signalOptions = useMemo(() => SIGNAL_KEYS.map(([value, k]) => ({ value, label: t(k) })), [t]);
  const signalLabel = useCallback((sig) => (SIGNAL_KEYS.find(([k]) => k === sig) ? t(SIGNAL_KEYS.find(([k]) => k === sig)[1]) : humanize(sig)), [t]);

  const canView = can("risk.view");
  const canRun = can("risk.run");
  const canCfg = can("risk.view_config");

  const jur = useFetch("/jurisdictions", { jurisdiction_type: "DISTRICT" }, { enabled: canView || canCfg });
  const districts = useMemo(() => jur.data || [], [jur.data]);

  const q = useFetch("/risk-queue", { page, page_size: mobile ? 10 : 25, district_id: districtId, risk_band: band }, { enabled: canView });
  const result = useMemo(() => (q.data ? { data: q.data, meta: q.meta } : null), [q.data, q.meta]);
  const error = runError || q.error;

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
    const tot = [fbCrit, fbHigh, fbMed, fbLow].map((x) => x.meta?.total);
    if (fb && tot.every((x) => x != null)) return { CRITICAL: tot[0], HIGH: tot[1], MEDIUM: tot[2], LOW: tot[3], NOT_ASSESSED: na };
    return null;
  }, [q.meta, dash.data, naQ.meta, fb, fbCrit.meta, fbHigh.meta, fbMed.meta, fbLow.meta]);

  const run = async () => {
    setRunning(true); setRunError(null);
    try {
      const r = await api.post("/risk-assessments", {});
      const info = r.data.data;
      setRunInfo(info);
      toast.success(t("rqRunSuccess", { n: info.assessed }));
      invalidate("/risk-queue"); invalidate("/dashboard"); invalidate("/projects");
    } catch (e) {
      const err = errorMessage(e);
      setRunError(err);
      toast.error(err.message);
    } finally { setRunning(false); }
  };

  if (!canView && !canRun) return <div className="page rq-page"><Empty title={t("rqForbiddenTitle")} testId="risk-forbidden" /></div>;

  const rows = result ? result.data.filter((it) => !signal || it.triggered_signals.includes(signal)) : [];
  const setBand = (b) => { setF({ band: b }); setOpen(null); };
  const totalAll = counts ? BANDS.reduce((a, b) => a + (counts[b] || 0), 0) : null;
  const emptyNoFilter = result && result.meta.total === 0 && !band && !districtId;

  return (
    <div className="page rq-page" data-testid="risk-queue-page">
      <PageHeader kicker={t("rqHeaderKicker")} title={t("rqHeaderTitle")}>
        {canView && can("report.export") && <ExportQueueButton riskBand={band} districtId={districtId} />}
        {can("risk.view_config") && (
          <button className="btn btn-ghost" onClick={() => setCfgOpen(true)} data-testid="open-config-btn"><Settings2 size={14} /> {t("rqConfigBtn")}</button>
        )}
        {canRun && (
          <button className="btn btn-primary" onClick={run} disabled={running} data-testid="run-analysis-btn"><Play size={14} /> {running ? t("rqRunningBtn") : t("rqRunBtn")}</button>
        )}
      </PageHeader>

      {canView && (
        <p className="notice" data-testid="queue-disclaimer">{t("rqDisclaimer")}</p>
      )}
      <div aria-live="polite">
        {running && <p className="notice" data-testid="run-progress">{t("rqRunningNote")}</p>}
        {runInfo && !running && (
          <p className="notice ok rq-run-summary" data-testid="run-result-note">
            {t("rqRunResultNote", { n: runInfo.assessed, ver: runInfo.scoring_config_version })}
          </p>
        )}
      </div>
      <ErrorNote error={error} />
      <TopProgress active={q.isValidating && !!result} />

      {!canView && <Empty title={t("rqNoViewTitle")} testId="queue-no-view" />}

      {canView && (
        <>
          <div className="rq-strip" data-testid="queue-summary">
            <button type="button" className="rq-chip" aria-pressed={band === ""} onClick={() => setBand("")} data-testid="summary-all">
              <span className="rq-chip-count">{totalAll ?? "—"}</span><span className="rq-chip-label">{t("rqAllAssessed")}</span>
            </button>
            {BANDS.map((b) => (
              <button type="button" key={b} className="rq-chip" aria-pressed={band === b} onClick={() => setBand(band === b ? "" : b)} data-testid={`summary-${b}`}>
                <span className="rq-chip-count">{counts ? counts[b] : "—"}</span>
                <span className="rq-chip-label"><RiskBadge band={b} /></span>
              </button>
            ))}
          </div>

          <FilterBar testId="queue-filters">
            <FormField label={t("rqPriorityBandFilter")}>
              {(p) => <Select {...p} value={band} onChange={(e) => setBand(e.target.value)} data-testid="queue-band-filter"
                placeholder={t("rqAllPriorities")} options={BANDS.map((b) => ({ value: b, label: labelRiskBand(b, lang) }))} />}
            </FormField>
            {districts.length === 0 && jur.data == null && !jur.error && (canView || canCfg) && <div className="rq-filter-ph" aria-hidden="true" />}
            {districts.length > 0 && (
              <FormField label={t("projDistrictFilter")}>
                {(p) => <Select {...p} value={districtId} onChange={(e) => { setF({ district_id: e.target.value }); setOpen(null); }} data-testid="queue-district-filter"
                  placeholder={t("rqAllDistrictsScope")} options={districts.map((d) => ({ value: d.id, label: d.name }))} />}
              </FormField>
            )}
            <FormField label={t("rqSignalFilter")}>
              {(p) => <Select {...p} aria-describedby="rq-signal-note" value={signal} onChange={(e) => setF({ signal: e.target.value, page })} data-testid="queue-signal-filter"
                placeholder={t("rqAnySignal")} options={signalOptions} />}
            </FormField>
          </FilterBar>
          <p className="rq-filter-note small muted" id="rq-signal-note">{t("rqSignalFilterHint")}</p>

          {!result && !error && <Skeleton lines={6} height={44} testId="queue-loading" />}
          {emptyNoFilter && (
            <Empty title={t("rqEmptyTitle")} testId="queue-empty">
              {canRun ? t("rqEmptyCanRun") : t("rqEmptyCannotRun")}
            </Empty>
          )}
          {result && result.meta.total === 0 && !emptyNoFilter && <Empty title={t("rqNoMatchTitle")} testId="queue-no-match">{t("rqNoMatchBody")}</Empty>}
          {result && result.meta.total > 0 && rows.length === 0 && <Empty title={t("rqNoSignalMatchTitle")} testId="queue-no-signal-match">{t("rqNoSignalMatchBody")}</Empty>}
          {rows.length > 0 && (
            <DataTable className="rq-table" caption={t("rqTableCaption")} testId="risk-queue-table">
              <colgroup>
                <col className="rq-col-rank" /><col className="rq-col-project" /><col className="rq-col-district" /><col className="rq-col-band" />
                <col className="rq-col-score" /><col className="rq-col-cov" /><col className="rq-col-signals" />
              </colgroup>
              <thead><tr>
                <th className="rq-c-rank">#</th><th className="rq-c-project">{t("rqColProject")}</th><th className="rq-c-district">{t("projColDistrict")}</th><th className="rq-c-band">{t("rqColBandPriority")}</th><th className="rq-c-score">{t("rqColScore")}</th>
                <th className="rq-c-cov" title={t("rqColCovTitle")}>{t("rqColCovShort")}</th><th className="rq-c-signals">{t("rqColSignals")}</th>
              </tr></thead>
              <tbody>
                {rows.map((it, i) => (
                  <QueueRow key={it.id} item={it} rank={(result.meta.page - 1) * result.meta.page_size + i + 1}
                    open={open === it.id} onToggle={onToggle} onPrefetch={onPrefetch} signalLabel={signalLabel} lang={lang} t={t} cols={cols} />
                ))}
              </tbody>
            </DataTable>
          )}
          {result && <Pager meta={result.meta} onPage={(pg) => { setF({ page: pg }); setOpen(null); }} />}
        </>
      )}

      <ConfigPanel open={cfgOpen} onClose={() => setCfgOpen(false)} districts={districts} />
    </div>
  );
}
