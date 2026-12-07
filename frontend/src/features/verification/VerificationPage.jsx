import { Suspense, lazy, useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ClipboardCheck, ExternalLink, Info } from "lucide-react";
import { invalidate, useFetch, usePrefetch, useUrlFilters } from "../../shared/hooks";
import { Badge, DataTable, Empty, ErrorNote, FilterBar, FormField, NoAccess, PageHeader, Pager, Select, Skeleton, Tabs, TopProgress, formatDate } from "../../shared/ui";
import { useCan } from "../../app/MeContext";
import { useTx } from "../../shared/tx";
import "./verification.css";

// Built by the Progress tab owner and shared with the project page, so a decision looks identical everywhere.
// Contract: <VerifyProgressDialog open project={{ id, title, ... }} update={progressUpdate} onClose onDone />
const VerifyProgressDialog = lazy(() => import("../projects/VerifyProgressDialog"));

const STATUSES = ["UNVERIFIED", "VERIFIED", "REJECTED"];
const TAB_ID = { UNVERIFIED: "pending", VERIFIED: "verified", REJECTED: "rejected" };
const PAGE_SIZE = 20;
const FETCH_ALL = 100;
const OVERDUE_DAYS = 30;

const pct = (v) => (v === null || v === undefined || v === "" ? "—" : `${Number(Number(v).toFixed(2))}%`);
const person = (name) => String(name || "").replace(/\s*\([^)]*\)\s*$/, "").trim();
const bucketOf = (age) => (age < 7 ? "lt7" : age <= 30 ? "7to30" : "gt30");

export default function VerificationPage() {
  const can = useCan();
  const tx = useTx();
  const allowed = can("project.verify_progress");
  const [f, setF] = useUrlFilters({ status: "UNVERIFIED", district_id: "", age: "", page: 1 });
  const status = STATUSES.includes(f.status) ? f.status : "UNVERIFIED";
  const { district_id: districtId, age, page } = f;
  const [review, setReview] = useState(null);
  const prefetch = usePrefetch();
  const onPrefetch = useCallback((id) => prefetch(`/projects/${id}`), [prefetch]);

  const jur = useFetch("/jurisdictions", { jurisdiction_type: "DISTRICT" }, { enabled: allowed });
  const districts = useMemo(() => jur.data || [], [jur.data]);

  // The age filter is client-side (the API has no age parameter): fetch the whole scoped list and page it locally.
  const clientPaged = Boolean(age);
  const q = useFetch("/progress-updates", { status, district_id: districtId, page: clientPaged ? 1 : page, page_size: clientPaged ? FETCH_ALL : PAGE_SIZE }, { enabled: allowed });

  const all = q.data;
  const rows = useMemo(() => {
    if (!all) return null;
    const list = clientPaged ? all.filter((it) => bucketOf(it.age_days ?? 0) === age) : all;
    return clientPaged ? list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) : list;
  }, [all, clientPaged, age, page]);
  const meta = useMemo(() => {
    if (!all) return null;
    if (!clientPaged) return q.meta;
    return { total: all.filter((it) => bucketOf(it.age_days ?? 0) === age).length, page, page_size: PAGE_SIZE };
  }, [all, clientPaged, age, page, q.meta]);

  const pending = useFetch("/progress-updates", { status: "UNVERIFIED", district_id: districtId, page: 1, page_size: 1 }, { enabled: allowed && status !== "UNVERIFIED" });
  const pendingTotal = status === "UNVERIFIED" ? q.meta?.total : pending.meta?.total;

  const tabs = STATUSES.map((s) => ({
    id: TAB_ID[s], testId: `verify-tab-${TAB_ID[s]}`,
    label: s === "UNVERIFIED" ? tx("verify.queue.tab.pending", "Pending") : s === "VERIFIED" ? tx("verify.queue.tab.verified", "Verified") : tx("verify.queue.tab.rejected", "Rejected"),
    count: s === "UNVERIFIED" ? pendingTotal : undefined,
  }));
  const activeTab = TAB_ID[status];

  const ageOptions = [
    { value: "lt7", label: tx("verify.queue.age.lt7", "Under 7 days") },
    { value: "7to30", label: tx("verify.queue.age.mid", "7 to 30 days") },
    { value: "gt30", label: tx("verify.queue.age.gt30", "Over 30 days") },
  ];

  if (!allowed) {
    return (
      <div className="page" data-testid="verification-page">
        <NoAccess title={tx("verify.queue.noaccess.title", "Progress verification is not available for your role")} allowed={tx("verify.queue.noaccess.who", "District Authority")} testId="verification-no-access">
          {tx("verify.queue.noaccess.body", "Only the District Authority of the project's district can verify reported progress.")}
        </NoAccess>
      </div>
    );
  }

  const pendingView = status === "UNVERIFIED";
  const hasFilter = Boolean(districtId || age);
  const onDone = () => {
    setReview(null);
    invalidate("/progress-updates"); invalidate("/projects"); invalidate("/dashboard"); invalidate("/risk-queue");
  };
  const emptyTitle = pendingView ? tx("verify.queue.empty.title", "Nothing waiting") : tx("verify.queue.empty.decided", "No decisions here yet");
  const emptyBody = hasFilter ? tx("verify.queue.empty.filtered", "No progress updates match these filters. Clear a filter to see more.")
    : pendingView ? tx("verify.queue.empty.body", "Every progress update reported in your districts has been reviewed.")
      : tx("verify.queue.empty.decidedBody", "Decisions you make will be listed here.");

  return (
    <div className="page vq" data-testid="verification-page">
      <PageHeader kicker={tx("verify.queue.kicker", "Work")} title={tx("verify.queue.title", "Progress verification")} />
      <p className="notice vq-note" data-testid="verification-explainer">
        <Info size={15} aria-hidden="true" />
        <span>{tx("verify.queue.explainer", "Implementing agencies report physical progress. Verification is your human review of that report. Verified figures feed the risk analysis, and your decision is final for the update (a new report replaces it). A risk signal is not a finding about anyone.")}</span>
      </p>
      <ErrorNote error={q.error} />
      <TopProgress active={q.isValidating && !!all} />

      <Tabs tabs={tabs} value={activeTab} label={tx("verify.queue.tabs", "Decision status")}
        onChange={(id) => setF({ status: Object.keys(TAB_ID).find((k) => TAB_ID[k] === id) })} />

      <FilterBar testId="verification-filters">
        {districts.length > 0 && (
          <FormField label={tx("verify.queue.filter.district", "District")}>
            {(p) => <Select {...p} value={districtId} onChange={(e) => setF({ district_id: e.target.value })} data-testid="verification-district-filter"
              placeholder={tx("verify.queue.filter.allDistricts", "All my districts")} options={districts.map((d) => ({ value: d.id, label: d.name }))} />}
          </FormField>
        )}
        <FormField label={tx("verify.queue.filter.age", "Waiting time")}>
          {(p) => <Select {...p} value={age} onChange={(e) => setF({ age: e.target.value })} data-testid="verification-age-filter"
            placeholder={tx("verify.queue.filter.anyAge", "Any time")} options={ageOptions} />}
        </FormField>
      </FilterBar>

      {!rows && !q.error && <Skeleton lines={6} height={44} testId="verification-loading" />}
      {rows && rows.length === 0 && (
        <Empty title={emptyTitle} testId="verification-empty">{emptyBody}</Empty>
      )}
      {rows && rows.length > 0 && (
        <DataTable className="vq-table" caption={tx("verify.queue.caption", "Progress updates")} testId="verification-table">
          <colgroup>
            <col className="vq-col-project" /><col className="vq-col-district" /><col className="vq-col-agency" /><col className="vq-col-rep" />
            <col className="vq-col-last" /><col className="vq-col-age" /><col className="vq-col-act" />
          </colgroup>
          <thead><tr>
            <th className="vq-c-project">{tx("verify.queue.col.project", "Project")}</th>
            <th className="vq-c-district">{tx("verify.queue.col.district", "District")}</th>
            <th className="vq-c-agency">{tx("verify.queue.col.agency", "Agency and reporter")}</th>
            <th className="vq-c-rep">{tx("verify.queue.col.reported", "Reported")}</th>
            <th className="vq-c-last">{pendingView ? tx("verify.queue.col.lastVerified", "Last verified") : tx("verify.queue.col.verifiedValue", "Verified value")}</th>
            <th className="vq-c-age">{pendingView ? tx("verify.queue.col.age", "Waiting") : tx("verify.queue.col.decided", "Decided")}</th>
            <th className="vq-c-act">{tx("verify.queue.col.action", "Action")}</th>
          </tr></thead>
          <tbody>
            {rows.map((it) => {
              const p = it.project || {};
              const pid = it.project_id || p.id;
              const overdue = pendingView && (it.age_days ?? 0) > OVERDUE_DAYS;
              return (
                <tr key={it.id} className="vq-row" data-testid={`verification-row-${p.source_project_id || it.id}`}>
                  <td className="vq-c-project">
                    <Link to={`/projects/${pid}?tab=progress`} className="row-link vq-title" title={p.title} onMouseEnter={() => onPrefetch(pid)} onFocus={() => onPrefetch(pid)}>{p.title}</Link>
                    <div className="small muted vq-meta"><span className="mono">{p.source_project_id}</span><span className="vq-meta-dist">{` · ${p.district_name || ""}`}</span></div>
                  </td>
                  <td className="vq-c-district" title={p.district_name}>{p.district_name || "—"}</td>
                  <td className="vq-c-agency">
                    <div className="vq-clip" title={it.reporter_agency || ""}>{it.reporter_agency || "—"}</div>
                    <div className="small muted vq-clip" title={person(it.reported_by?.display_name)}>{person(it.reported_by?.display_name) || "—"}</div>
                  </td>
                  <td className="vq-c-rep num">{pct(it.reported_physical_progress)}</td>
                  <td className="vq-c-last num">{pendingView ? pct(it.last_verified_physical_progress) : (it.verification_status === "REJECTED" ? tx("verify.queue.rejectedValue", "Rejected") : pct(it.verified_physical_progress))}</td>
                  <td className="vq-c-age">
                    {pendingView
                      ? <Badge tone={overdue ? "error" : "neutral"} testId={`verification-age-${p.source_project_id || it.id}`}>{tx("verify.queue.days", "{n} d", { n: it.age_days ?? 0 })}{overdue ? ` · ${tx("verify.queue.overdue", "overdue")}` : ""}</Badge>
                      : <span className="small">{formatDate(it.verified_at)}</span>}
                  </td>
                  <td className="vq-c-act">
                    <div className="vq-actions btn-group-equal">
                      {pendingView && (
                        <button type="button" className="btn btn-primary btn-sm btn-equal" onClick={() => setReview(it)} data-testid={`verification-review-${p.source_project_id || it.id}`}>
                          <ClipboardCheck size={14} aria-hidden="true" /> {tx("verify.queue.review", "Review")}
                        </button>
                      )}
                      <Link className="btn btn-ghost btn-sm btn-equal" to={`/projects/${pid}?tab=progress`} data-testid={`verification-open-${p.source_project_id || it.id}`}>
                        <ExternalLink size={14} aria-hidden="true" /> {tx("verify.queue.open", "Open project")}
                      </Link>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </DataTable>
      )}
      {meta && meta.total > 0 && <Pager meta={meta} onPage={(pg) => setF({ page: pg })} />}

      {review && (
        <Suspense fallback={null}>
          <VerifyProgressDialog open project={{ ...review.project, id: review.project_id || review.project?.id }} update={review} onClose={() => setReview(null)} onDone={onDone} />
        </Suspense>
      )}
    </div>
  );
}
