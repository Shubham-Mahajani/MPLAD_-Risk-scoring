import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Activity, BarChart3, Coins, FolderKanban, Gauge, ListOrdered, Play, ShieldCheck, Upload, Wallet } from "lucide-react";
import { useFetch } from "../../shared/hooks";
import { useCan, useMe, ROLE_LABELS } from "../../app/MeContext";
import { Badge, Card, DataTable, ErrorNote, Money, MoneyCompact, PageHeader, Skeleton, StatCard, StatGrid, TopProgress, formatDateTime, humanize } from "../../shared/ui";
import "./dashboard.css";

const STATUS_ORDER = ["RECOMMENDED", "UNDER_FEASIBILITY_REVIEW", "SANCTIONED", "AGENCY_ASSIGNED", "IN_PROGRESS",
  "COMPLETION_REPORTED", "UNDER_VERIFICATION", "COMPLETED", "ON_HOLD", "REJECTED", "CANCELLED"];
const BAND_ORDER = ["LOW", "MEDIUM", "HIGH", "CRITICAL", "INSUFFICIENT_DATA", "NOT_ASSESSED"];
const BAND_LABEL = { LOW: "Low", MEDIUM: "Medium", HIGH: "High", CRITICAL: "Critical", INSUFFICIENT_DATA: "Insufficient data", NOT_ASSESSED: "Not assessed" };
const DETECTORS = [
  ["COST_OUTLIER", "Unusual cost versus benchmark"],
  ["PAYMENT_PROGRESS_GAP", "Payments ahead of reported progress"],
  ["DUPLICATE_SCOPE", "Possible duplicate scope"],
  ["CONTRACTOR_CONCENTRATION", "Contractor concentration"],
];

const hasKeys = (o) => o && typeof o === "object" && Object.keys(o).length > 0;
const isNum = (v) => v !== null && v !== undefined && !Number.isNaN(Number(v));
// average_reported_progress is already 0-100; coverage/completeness are 0-1 ratios.
const pctPoints = (v) => (isNum(v) ? Math.round(Number(v)) : null);
const pctRatio = (v) => (isNum(v) ? Math.round(Number(v) * 100) : null);

function WidgetEmpty({ children, testId }) {
  return <p className="dash-empty" data-testid={testId}>{children}</p>;
}

function StackBar({ items, label, classFor, testId }) {
  const total = items.reduce((a, i) => a + i.n, 0);
  const text = items.filter((i) => i.n > 0).map((i) => `${i.label} ${i.n}`).join(", ");
  return (
    <div data-testid={testId}>
      <div className="stackbar" role="img" aria-label={`${label}: ${text || "no data"}`}>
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
  if (!hasKeys(bands) || !total) return <span className="muted small">Unavailable</span>;
  const text = BAND_ORDER.map((b) => `${BAND_LABEL[b]} ${bands[b] || 0}`).join(", ");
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
        <PageHeader kicker="Overview" title="Dashboard" />
        <ErrorNote error={state.error} />
        <div><button type="button" className="btn btn-primary" onClick={load} data-testid="dashboard-retry">Retry</button></div>
      </div>
    );
  }
  if (!d) return null;

  const statusItems = STATUS_ORDER.map((k, i) => ({ key: k, n: d.projects_by_status?.[k] || 0, label: humanize(k), idx: i + 1 }));
  const bandItems = BAND_ORDER.map((k) => ({ key: k, n: d.risk_bands?.[k] || 0, label: BAND_LABEL[k] }));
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
  const scopeText = nd ? `${nd} district${nd > 1 ? "s" : ""} in scope` : "All permitted records";

  const kpis = [
    <StatCard key="p" label={isIA ? "Assigned works" : isMP ? "Recommended works" : "Active projects"} value={isMP ? recommended : d.projects_total} hint={isMP ? `of ${d.projects_total} in scope` : "in your scope"} icon={FolderKanban} testId="kpi-projects" />,
    !isMP && <StatCard key="s" label="Total sanctioned" value={<MoneyCompact value={d.financials?.total_sanctioned} />} tone="accent" icon={Coins} testId="kpi-sanctioned" />,
    hasFin && !isMP && <StatCard key="pd" label="Total paid" value={<MoneyCompact value={d.financials.total_paid} />} icon={Wallet} testId="kpi-paid" />,
    progress !== null && <StatCard key="pr" label="Average reported progress" value={`${progress}%`} hint="latest update per project" icon={Gauge} tone="info" testId="kpi-progress" />,
    cov !== null && <StatCard key="c" label="Average coverage" value={`${cov}%`} hint="share of checks with usable data" icon={ShieldCheck} testId="kpi-coverage" />,
    comp !== null && <StatCard key="dc" label="Data completeness" value={`${comp}%`} hint="low values mean unavailable data, not low risk" icon={BarChart3} testId="kpi-completeness" />,
  ].filter(Boolean);

  const statusWide = isMP || isIA || !canRisk;

  return (
    <div className="dash" data-testid="dashboard-page">
      <TopProgress active={res.isValidating} />
      <section className="dash-hero" data-testid="dashboard-hero" aria-label="Overview">
        <div>
          <h1>Namaste{me?.display_name ? `, ${me.display_name.replace(/\s*\([^)]*\)\s*$/, "").trim()}` : ""}</h1>
          <p>
            {isIA ? "Your assigned works and their reported progress." : isMP ? "Recommended works and where they stand." : "Where projects, risk signals and reviews stand today."}
          </p>
        </div>
        <div className="dash-hero-meta">
          <Badge tone="accent">{ROLE_LABELS[role] || humanize(role || "")}</Badge>
          <Badge tone="neutral">{scopeText}</Badge>
          <Badge tone="warn">Synthetic data</Badge>
          {districtOptions.length > 1 && (
            <label className="dash-filter">District
              <select value={districtId} onChange={(e) => setDistrictId(e.target.value)} data-testid="dashboard-district-filter">
                <option value="">All my districts</option>
                {districtOptions.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
              </select>
            </label>
          )}
        </div>
      </section>

      {state.error && (
        <div>
          <ErrorNote error={state.error} />
          <button type="button" className="btn btn-ghost btn-sm" onClick={load} data-testid="dashboard-retry">Retry</button>
        </div>
      )}
      <div className="sr-only" aria-live="polite">{state.loading ? "Refreshing dashboard" : "Dashboard updated"}</div>

      <div className="kpi-wrap" data-n={kpis.length}><StatGrid>{kpis}</StatGrid></div>

      <div className="dash-grid">
        <Card title={isIA ? "Your works by status" : "Project status"} subtitle="In lifecycle order" testId="widget-status" className={statusWide ? "wide" : ""}>
          {d.projects_total ? (
            <StackBar items={statusItems} label="Projects by status" testId="status-breakdown" classFor={(i) => `seg-${i.idx}`} />
          ) : <WidgetEmpty testId="status-empty">No projects in your scope yet.</WidgetEmpty>}
        </Card>

        {canRisk && (
          <Card title="Risk bands" subtitle="Latest assessment per project" testId="widget-risk-bands">
            {hasKeys(d.risk_bands) && assessed > 0 ? (
              <StackBar items={bandItems} label="Projects by risk band" testId="risk-band-chart" classFor={(i) => `band-${i.key}`} />
            ) : <WidgetEmpty testId="risk-empty">No assessments yet — run analysis.</WidgetEmpty>}
            <p className="dash-note" data-testid="risk-guardrail">Risk bands are review-priority signals, not fraud probabilities. Each requires verification.</p>
          </Card>
        )}

        {canRisk && (
          <Card title="Detector triggers" subtitle="Projects showing a potential anomaly" testId="widget-detectors">
            {hasKeys(triggers) && assessed > 0 ? (
              <ul className="hbars" data-testid="detector-triggers">
                {DETECTORS.map(([k, label]) => (
                  <li key={k}>
                    <span>{label}</span>
                    <span className="track" aria-hidden="true"><span className="fill seg-3" style={{ width: `${((triggers[k] || 0) / maxTrig) * 100}%` }} /></span>
                    <span className="val">{triggers[k] || 0}</span>
                  </li>
                ))}
              </ul>
            ) : <WidgetEmpty testId="detectors-empty">No assessments yet — run analysis.</WidgetEmpty>}
          </Card>
        )}

        {hasKeys(d.investigations_by_status) && (
          <Card title="Investigations" subtitle="By status" testId="widget-investigations">
            <ul className="legend">
              {Object.entries(d.investigations_by_status).map(([k, n]) => <li key={k}>{humanize(k)}<span className="n">{n}</span></li>)}
            </ul>
          </Card>
        )}

        {canRisk && !isIA && (
          <Card title="Districts" subtitle="Projects, sanctioned amount and risk-band mix" testId="widget-districts" className="wide">
            {districts.length ? (
              <DataTable caption="District summary" compact testId="district-table">
                <thead><tr><th scope="col">District</th><th scope="col" className="right">Projects</th><th scope="col" className="right">Sanctioned</th><th scope="col">Risk-band mix</th><th scope="col">Open</th></tr></thead>
                <tbody>
                  {districts.map((x) => (
                    <tr key={x.district_id} data-testid={`district-row-${x.district_id}`}>
                      <td>{x.district_name}</td>
                      <td className="right num">{x.projects_total}</td>
                      <td className="right"><Money value={x.total_sanctioned} /></td>
                      <td><MiniBand bands={x.risk_bands} total={x.projects_total} /></td>
                      <td>
                        {can("project.view") && <Link to={`/projects?district_id=${encodeURIComponent(x.district_id)}`}>Projects</Link>}{" "}
                        <Link to={`/risk-queue?district_id=${encodeURIComponent(x.district_id)}`}>Risk queue</Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            ) : <WidgetEmpty testId="districts-empty">No district data in your scope.</WidgetEmpty>}
          </Card>
        )}

        <Card title="Recent activity" subtitle="Latest audit events" testId="widget-activity" actions={can("audit.view") ? <Link to="/audit" data-testid="activity-all">View audit trail</Link> : null}>
          {activity.length ? (
            <ul className="activity" data-testid="activity-feed">
              {activity.map((a, i) => (
                <li key={`${a.occurred_at}-${i}`}>
                  <span>{humanize(a.action)} <span className="muted">· {humanize(a.entity_type)}</span></span>
                  <time className="when" dateTime={a.occurred_at}>{formatDateTime(a.occurred_at)}</time>
                </li>
              ))}
            </ul>
          ) : <WidgetEmpty testId="activity-empty">No recent activity.</WidgetEmpty>}
        </Card>

        <Card title="Quick actions" testId="widget-quick-actions">
          <div className="quick">
            {(canRisk || can("risk.run")) && <Link className="btn btn-primary" to="/risk-queue" data-testid="qa-risk-queue"><ListOrdered size={14} /> Open risk queue</Link>}
            {can("project.view") && <Link className="btn btn-ghost" to="/projects" data-testid="qa-projects"><FolderKanban size={14} /> Project register</Link>}
            {can("ingestion.upload") && <Link className="btn btn-ghost" to="/ingestion" data-testid="qa-upload"><Upload size={14} /> Upload workbook</Link>}
            {can("risk.run") && <Link className="btn btn-ghost" to="/risk-queue" data-testid="qa-run"><Play size={14} /> Run analysis</Link>}
            {can("audit.view") && <Link className="btn btn-ghost" to="/audit" data-testid="qa-audit"><Activity size={14} /> Audit trail</Link>}
          </div>
          <p className="dash-note">Analysis is run from the risk queue. All figures are synthetic and for decision support only.</p>
        </Card>
      </div>
    </div>
  );
}
