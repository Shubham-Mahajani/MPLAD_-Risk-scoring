import { useState } from "react";
import { Link } from "react-router-dom";
import { invalidate, useFetch } from "../../shared/hooks";
import { Empty, ErrorNote, PageHeader, Pager, Spinner, Tag, formatDateTime, humanize, Select } from "../../shared/ui";
import { useCan } from "../../app/MeContext";
import { useLang } from "../../app/lang";
import { INV_STATUSES, invStatusTone, outcomeTone } from "./labels";
import CreateInvestigationButton from "./CreateInvestigationButton";
import "./investigations.css";

function Filters({ filters, setFilters, t }) {
  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value, page: 1 }));
  return (
    <div className="filters" data-testid="investigation-filters">
      <label className="field"><span>{t("invFilterStatus")}</span>
        <Select value={filters.investigation_status} onChange={set("investigation_status")} data-testid="investigation-status-filter">
          <option value="">{t("projAnyStatus")}</option>
          {INV_STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
        </Select>
      </label>
      <label className="field"><span>{t("invFilterProjectId")}</span>
        <input value={filters.project_id} onChange={set("project_id")} placeholder={t("invProjectIdPlaceholder")} data-testid="investigation-project-filter" />
      </label>
    </div>
  );
}

function Row({ i, t }) {
  return (
    <tr data-testid={`investigation-row-${i.id}`}>
      <td><Link to={`/investigations/${i.id}`} className="row-link cell-text-3" title={i.title} data-testid={`investigation-link-${i.id}`}>{i.title}</Link>
        <div className="mono small muted">{i.id}</div></td>
      <td><span className="cell-text-2" title={i.project?.title}>{i.project?.title}</span><div className="mono small muted">{i.project?.source_project_id} · {i.project?.district_name}</div></td>
      <td><Tag tone={invStatusTone(i.investigation_status)}>{humanize(i.investigation_status)}</Tag></td>
      <td>{i.outcome ? <Tag tone={outcomeTone(i.outcome)}>{humanize(i.outcome)}</Tag> : <span className="muted small cell-chip">{t("invPending")}</span>}</td>
      <td className="small"><span className="cell-text-2" title={i.assigned_reviewer?.display_name || i.assigned_reviewer?.email || undefined}>{i.assigned_reviewer?.display_name || i.assigned_reviewer?.email || <span className="muted">{t("projUnassigned")}</span>}</span></td>
      <td className="small"><span className="cell-text-2">{formatDateTime(i.opened_at)}</span></td>
    </tr>
  );
}

export default function InvestigationsPage() {
  const can = useCan();
  const { t } = useLang();
  const [filters, setFilters] = useState({ investigation_status: "", project_id: "", page: 1 });

  const allowed = can("investigation.view");
  const params = { page: filters.page, page_size: 20 };
  if (filters.investigation_status) params.investigation_status = filters.investigation_status;
  if (filters.project_id.trim()) params.project_id = filters.project_id.trim();
  // Shared SWR cache: deduped (no StrictMode/double fetch), instant on revisit, refreshed after create.
  const res = useFetch("/investigations", params, { enabled: allowed });
  const state = { items: res.error ? [] : res.data, meta: res.meta, error: res.error ? res.error : null };
  const load = () => invalidate("/investigations");

  if (!allowed) return <div className="page"><Empty title={t("invNotPermittedTitle")} testId="investigations-not-permitted">{t("invNotPermittedBody")}</Empty></div>;
  return (
    <div className="page" data-testid="investigations-page">
      <PageHeader kicker={t("invKicker")} title={t("investigations")}>
        {can("investigation.create") && <CreateInvestigationButton onCreated={load} />}
      </PageHeader>
      <p className="notice">{t("invNotice")}</p>
      <Filters filters={filters} setFilters={setFilters} t={t} />
      <ErrorNote error={state.error} testId="investigations-error" />
      {!state.items ? <Spinner /> : state.items.length === 0 ? (
        <Empty title={t("invEmptyTitle")} testId="investigations-empty">{t("invEmptyBody")}</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table" data-testid="investigations-table">
            <thead><tr><th>{t("invColCase")}</th><th>{t("rqColProject")}</th><th>{t("invFilterStatus")}</th><th>{t("invColOutcome")}</th><th>{t("invColReviewer")}</th><th>{t("invColOpened")}</th></tr></thead>
            <tbody>{state.items.map((i) => <Row key={i.id} i={i} t={t} />)}</tbody>
          </table>
        </div>
      )}
      <Pager meta={state.meta} onPage={(page) => setFilters((f) => ({ ...f, page }))} />
    </div>
  );
}
