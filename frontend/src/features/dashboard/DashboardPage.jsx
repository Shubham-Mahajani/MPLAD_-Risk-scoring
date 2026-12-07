import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Activity, BarChart3, ClipboardCheck, Coins, FolderKanban, Gauge, ListOrdered, Play, ShieldCheck, Upload, Wallet } from "lucide-react";
import { useFetch } from "../../shared/hooks";
import { useCan, useMe } from "../../app/MeContext";
import { useLang } from "../../app/lang";
import { useTx } from "../../shared/tx";
import { auditActionLabel, labelProjectStatus, labelRiskBand, labelRole } from "../../shared/constants";
import { Badge, Card, DataTable, ErrorNote, Money, MoneyCompact, PageHeader, Skeleton, StatCard, StatGrid, TopProgress, formatDateTime, humanize, Select } from "../../shared/ui";
import "./dashboard.css";

const STATUS_ORDER = ["RECOMMENDED", "UNDER_FEASIBILITY_REVIEW", "SANCTIONED", "AGENCY_ASSIGNED", "IN_PROGRESS",
  "COMPLETION_REPORTED", "UNDER_VERIFICATION", "COMPLETED", "ON_HOLD", "REJECTED", "CANCELLED"];
const BAND_ORDER = ["LOW", "MEDIUM", "HIGH", "CRITICAL", "NOT_ASSESSED"];
const DETECTOR_KEYS = [
  ["COST_OUTLIER", "dashDetCost"],
  ["PAYMENT_PROGRESS_GAP", "dashDetPayGap"],
  ["DUPLICATE_SCOPE", "dashDetDup"],
  ["CONTRACTOR_CONCENTRATION", "dashDetConc"],
];

const ENTITY_HI = {
  PROJECT: "परियोजना",
  RISK_ASSESSMENT: "जोखिम मूल्यांकन",
  INGESTION_BATCH: "आयात बैच",
  SCORING_CONFIG: "स्कोरिंग कॉन्फ़िगरेशन",
  USER: "उपयोगकर्ता",
  BENCHMARK: "बेंचमार्क",
  PRICE_INDEX: "मूल्य सूचकांक",
  INVESTIGATION: "जाँच",
  EVIDENCE: "साक्ष्य",
};

const INV_STATUS_HI = {
  OPEN: "खुली",
  ASSIGNED: "सौंपी गई",
  UNDER_REVIEW: "समीक्षाधीन",
  ESCALATED: "उच्च स्तरीय",
  CLOSED: "बंद",
};

const hasKeys = (o) => o && typeof o === "object" && Object.keys(o).length > 0;
const isNum = (v) => v !== null && v !== undefined && !Number.isNaN(Number(v));
// average_reported_progress is already 0-100; coverage/completeness are 0-1 ratios.
const pctPoints = (v) => (isNum(v) ? Math.round(Number(v)) : null);
const pctRatio = (v) => (isNum(v) ? Math.round(Number(v) * 100) : null);

function WidgetEmpty({ children, testId }) {
  return <p className="dash-empty" data-testid={testId}>{children}</p>;
}

function StackBar({ items, label, classFor, testId }) {
  const { t } = useLang();
  const total = items.reduce((a, i) => a + i.n, 0);
  const text = items.filter((i) => i.n > 0).map((i) => `${i.label} ${i.n}`).join(", ");
  return (
    <div data-testid={testId}>
      <div className="stackbar" role="img" aria-label={`${label}: ${text || t("dashNoData")}`}>
        {items.filter((i) => i.n > 0).map((i) => (
          <span key={i.key} className={classFor(i)} style={{ width: `${(i.n / total) * 100}%` }} title={`${i.label}: ${i.n}`} />
        ))}
      </div>
      <ul className="legend">
        {items.map((i) => (
          <li key={i.key}><span className={`sw ${classFor(i)}`} aria-hidden="true" />{i.label}<span className="n">{i.n}</span></li>
        ))}
      </ul>
    </div>
  );
}

function MiniBand({ bands, total }) {
  const { lang, t } = useLang();
  if (!hasKeys(bands) || !total) return <span className="muted small">{t("commonUnavailable")}</span>;
  const text = BAND_ORDER.map((b) => `${labelRiskBand(b, lang)} ${bands[b] || 0}`).join(", ");
  return (
    <div className="mini-band" role="img" aria-label={text} title={text}>
      {BAND_ORDER.filter((b) => bands[b]).map((b) => <span key={b} className={`band-${b}`} style={{ width: `${(bands[b] / total) * 100}%` }} />)}
    </div>
  );
}

function Loading() {
  return (
    <div className="dash" data-testid="dashboard-loading" aria-busy="true">
      <Skeleton height={96} />
      <StatGrid>{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={92} />)}</StatGrid>
      <div className="dash-grid"><Skeleton height={190} /><Skeleton height={190} /><Skeleton height={190} /><Skeleton height={190} /></div>
    </div>
  );
}

export default function DashboardPage() {
  const can = useCan();
  const { me } = useMe() || {};
  const { lang, t } = useLang();
  const tx = useTx();
  const [districtId, setDistrictId] = useState("");
  const res = useFetch("/dashboard/summary", { district_id: districtId });
  const state = { loading: res.loading, data: res.data, error: res.error };
  const load = res.reload;

  const d = state.data;
  const role = me?.role || d?.scope?.role;
  const isIA = role === "IMPLEMENTING_AGENCY";
  const isMP = role === "MP_OFFICE";
  const canRisk = can("risk.view");
  const knownDistricts = useRef([]);
  if (!districtId && Array.isArray(d?.districts) && d.districts.length) {
    knownDistricts.current = d.districts.map((x) => ({ id: x.district_id, name: x.district_name }));
  }
  const districtOptions = useMemo(() => {
    const own = (me?.jurisdictions || []).filter((j) => j.jurisdiction_type === "DISTRICT");
    return own.length ? own : knownDistricts.current;
  }, [me, d]);

  if (state.loading && !d) return <Loading />;
  if (state.error && !d) {
    return (
      <div className="dash" data-testid="dashboard-page">
        <PageHeader kicker={t("overview")} title={t("dashboard")} />
        <ErrorNote error={state.error} />
        <div><button type="button" className="btn btn-primary" onClick={load} data-testid="dashboard-retry">{t("commonRetry")}</button></div>
      </div>
    );
  }
  if (!d) return null;

  const statusItems = STATUS_ORDER.map((k, i) => ({ key: k, n: d.projects_by_status?.[k] || 0, label: labelProjectStatus(k, lang), idx: i + 1 }));
  const bandItems = BAND_ORDER.map((k) => ({ key: k, n: d.risk_bands?.[k] || 0, label: labelRiskBand(k, lang) }));
  const assessed = bandItems.filter((b) => b.key !== "NOT_ASSESSED").reduce((a, b) => a + b.n, 0);
  const progress = pctPoints(d.average_reported_progress);
  const cov = pctRatio(d.average_coverage);
  const comp = pctRatio(d.average_data_completeness);
  const hasFin = d.financials && d.financials.total_paid !== null && d.financials.total_paid !== undefined;
  const triggers = d.detector_triggers || {};
  const maxTrig = Math.max(1, ...Object.values(triggers));
  const districts = d.districts || [];
  const activity = d.recent_activity || [];
  const recommended = d.projects_by_status?.RECOMMENDED || 0;
  const nd = d.scope?.district_ids?.length || 0;
  const scopeText = nd ? t("dashScopeDistrictsCount", { n: nd, unit: t(nd > 1 ? "dashDistrictPlural" : "dashDistrictSingle") }) : t("dashScopeAll");

  const pv = d.progress_verification && typeof d.progress_verification.pending === "number" ? d.progress_verification : null;
  const kpis = [
    <StatCard key="p" label={isIA ? t("dashKpiAssigned") : isMP ? t("dashKpiRecommended") : t("dashKpiActive")} value={isMP ? recommended : d.projects_total} hint={isMP ? t("dashKpiHintOf", { total: d.projects_total }) : t("dashKpiHintScope")} icon={FolderKanban} testId="kpi-projects" />,
    !isMP && <StatCard key="s" label={t("dashKpiSanctioned")} value={<MoneyCompact value={d.financials?.total_sanctioned} />} tone="accent" icon={Coins} testId="kpi-sanctioned" />,
    hasFin && !isMP && <StatCard key="pd" label={t("dashKpiPaid")} value={<MoneyCompact value={d.financials.total_paid} />} icon={Wallet} testId="kpi-paid" />,
    progress !== null && <StatCard key="pr" label={t("dashKpiProgress")} value={`${progress}%`} hint={t("dashKpiProgressHint")} icon={Gauge} tone="info" testId="kpi-progress" />,
    pv && <StatCard key="pv" label={tx("verify.dash.kpi", "Awaiting verification")} value={pv.pending} tone="warn" icon={ClipboardCheck} testId="kpi-verification"
      hint={tx("verify.dash.hint", "Progress updates · {v} verified, {r} rejected in 30 days", { v: pv.verified_30d || 0, r: pv.rejected_30d || 0 })} />,
    cov !== null && <StatCard key="c" label={t("dashKpiCoverage")} value={`${cov}%`} hint={t("dashKpiCoverageHint")} icon={ShieldCheck} testId="kpi-coverage" />,
    comp !== null && <StatCard key="dc" label={t("dashKpiCompleteness")} value={`${comp}%`} hint={t("dashKpiCompletenessHint")} icon={BarChart3} testId="kpi-completeness" />,
  ].filter(Boolean);

  const statusWide = isMP || isIA || !canRisk;

  return (
    <div className="dash" data-testid="dashboard-page">
      <TopProgress active={res.isValidating} />
      <section className="dash-hero" data-testid="dashboard-hero" aria-label={t("overview")}>
        <div>
          <h1>{t("homeNamaste")}{me?.display_name ? `, ${me.display_name.replace(/\s*\([^)]*\)\s*$/, "").trim()}` : ""}</h1>
          <p>
            {isIA ? t("dashLeadIA") : isMP ? t("dashLeadMP") : t("dashLeadDefault")}
          </p>
        </div>
        <div className="dash-hero-meta">
          <Badge tone="accent">{labelRole(role, lang)}</Badge>
          <Badge tone="neutral">{scopeText}</Badge>
          <Badge tone="warn">{t("dashBadgeSynthetic")}</Badge>
          {districtOptions.length > 1 && (
            <label className="dash-filter">{t("dashDistrictLabel")}
              <Select value={districtId} onChange={(e) => setDistrictId(e.target.value)} data-testid="dashboard-district-filter">
                <option value="">{t("dashAllMyDistricts")}</option>
                {districtOptions.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
              </Select>
            </label>
          )}
        </div>
      </section>

      {state.error && (
        <div>
          <ErrorNote error={state.error} />
          <button type="button" className="btn btn-ghost btn-sm" onClick={load} data-testid="dashboard-retry">{t("commonRetry")}</button>
        </div>
      )}
      <div className="sr-only" aria-live="polite">{state.loading ? t("dashRefreshing") : t("dashUpdated")}</div>

      <div className="kpi-wrap" data-n={kpis.length}><StatGrid>{kpis}</StatGrid></div>

      <div className="dash-grid">
        <Card title={isIA ? t("dashWidgetStatusIA") : t("dashWidgetStatus")} subtitle={t("dashWidgetStatusSub")} testId="widget-status" className={statusWide ? "wide" : ""}>
          {d.projects_total ? (
            <StackBar items={statusItems} label={t("dashProjectsByStatus")} testId="status-breakdown" classFor={(i) => `seg-${i.idx}`} />
          ) : <WidgetEmpty testId="status-empty">{t("dashNoProjects")}</WidgetEmpty>}
        </Card>

        {canRisk && (
          <Card title={t("dashWidgetRisk")} subtitle={t("dashWidgetRiskSub")} testId="widget-risk-bands">
            {hasKeys(d.risk_bands) && assessed > 0 ? (
              <StackBar items={bandItems} label={t("dashProjectsByBand")} testId="risk-band-chart" classFor={(i) => `band-${i.key}`} />
            ) : <WidgetEmpty testId="risk-empty">{t("dashNoAssessments")}</WidgetEmpty>}
            <p className="dash-note" data-testid="risk-guardrail">{t("dashRiskGuardrail")}</p>
          </Card>
        )}

        {canRisk && (
          <Card title={t("dashWidgetDetectors")} subtitle={t("dashWidgetDetectorsSub")} testId="widget-detectors">
            {hasKeys(triggers) && assessed > 0 ? (
              <ul className="hbars" data-testid="detector-triggers">
                {DETECTOR_KEYS.map(([k, msgKey]) => (
                  <li key={k}>
                    <span>{t(msgKey)}</span>
                    <span className="track" aria-hidden="true"><span className="fill seg-3" style={{ width: `${((triggers[k] || 0) / maxTrig) * 100}%` }} /></span>
                    <span className="val">{triggers[k] || 0}</span>
                  </li>
                ))}
              </ul>
            ) : <WidgetEmpty testId="detectors-empty">{t("dashNoAssessments")}</WidgetEmpty>}
          </Card>
        )}

        {hasKeys(d.investigations_by_status) && (
          <Card title={t("dashWidgetInvestigations")} subtitle={t("dashWidgetInvestigationsSub")} testId="widget-investigations"
            actions={can("investigation.view") ? <Link to="/investigations" className="small" data-testid="widget-investigations-link">{t("investigations")}</Link> : null}>
            <ul className="legend">
              {Object.entries(d.investigations_by_status).map(([k, n]) => (
                <li key={k}>{lang === "hi" ? (INV_STATUS_HI[k] || humanize(k)) : humanize(k)}<span className="n">{n}</span></li>
              ))}
            </ul>
          </Card>
        )}

        {canRisk && !isIA && (
          <Card title={t("dashWidgetDistricts")} subtitle={t("dashWidgetDistrictsSub")} testId="widget-districts" className="wide">
            {districts.length ? (
              <DataTable caption={t("dashDistrictSummary")} compact testId="district-table">
                <thead><tr><th scope="col">{t("dashDistrictLabel")}</th><th scope="col" className="right">{t("dashColProjects")}</th><th scope="col" className="right">{t("dashColSanctioned")}</th><th scope="col">{t("dashColBandMix")}</th><th scope="col">{t("dashColOpen")}</th></tr></thead>
                <tbody>
                  {districts.map((x) => (
                    <tr key={x.district_id} data-testid={`district-row-${x.district_id}`}>
                      <td title={x.district_name}><span className="cell-text-2">{x.district_name}</span></td>
                      <td className="right num">{x.projects_total}</td>
                      <td className="right"><Money value={x.total_sanctioned} /></td>
                      <td><MiniBand bands={x.risk_bands} total={x.projects_total} /></td>
                      <td>
                        {can("project.view") && <Link className="cell-chip" to={`/projects?district_id=${encodeURIComponent(x.district_id)}`}>{t("dashColProjects")}</Link>}{" "}
                        <Link className="cell-chip" to={`/risk-queue?district_id=${encodeURIComponent(x.district_id)}`}>{t("dashOpenRiskQueue")}</Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            ) : <WidgetEmpty testId="districts-empty">{t("dashNoDistricts")}</WidgetEmpty>}
          </Card>
        )}

        <Card title={t("dashWidgetActivity")} subtitle={t("dashWidgetActivitySub")} testId="widget-activity" actions={can("audit.view") ? <Link to="/audit" data-testid="activity-all">{t("dashViewAuditTrail")}</Link> : null}>
          {activity.length ? (
            <ul className="activity" data-testid="activity-feed">
              {activity.map((a, i) => (
                <li key={`${a.occurred_at}-${i}`}>
                  <span>
                    {auditActionLabel(a.action, lang)}{" "}
                    <span className="muted">· {lang === "hi" ? (ENTITY_HI[String(a.entity_type || "").toUpperCase()] || humanize(a.entity_type)) : humanize(a.entity_type)}</span>
                  </span>
                  <time className="when" dateTime={a.occurred_at}>{formatDateTime(a.occurred_at)}</time>
                </li>
              ))}
            </ul>
          ) : <WidgetEmpty testId="activity-empty">{t("dashNoActivity")}</WidgetEmpty>}
        </Card>

        <Card title={t("dashWidgetQuick")} testId="widget-quick-actions">
          <div className="quick">
            {(canRisk || can("risk.run")) && <Link className="btn btn-primary" to="/risk-queue" data-testid="qa-risk-queue"><ListOrdered size={14} /> {t("dashQaQueue")}</Link>}
            {can("project.view") && <Link className="btn btn-ghost" to="/projects" data-testid="qa-projects"><FolderKanban size={14} /> {t("dashQaProjects")}</Link>}
            {can("ingestion.upload") && <Link className="btn btn-ghost" to="/ingestion" data-testid="qa-upload"><Upload size={14} /> {t("dashQaUpload")}</Link>}
            {can("risk.run") && <Link className="btn btn-ghost" to="/risk-queue" data-testid="qa-run"><Play size={14} /> {t("dashQaRun")}</Link>}
            {can("audit.view") && <Link className="btn btn-ghost" to="/audit" data-testid="qa-audit"><Activity size={14} /> {t("dashQaAudit")}</Link>}
          </div>
          <p className="dash-note">{t("dashQuickNote")}</p>
        </Card>
      </div>
    </div>
  );
}
