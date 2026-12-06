import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { errorMessage, useApi } from "../../shared/api";
import { Empty, ErrorNote, PageHeader, Pager, Spinner, Tag, formatDateTime, humanize } from "../../shared/ui";
import { useCan } from "../../app/MeContext";
import { useLang } from "../../app/lang";
import { INV_STATUSES, invStatusTone, outcomeTone } from "./labels";
import CreateInvestigationButton from "./CreateInvestigationButton";
import "./investigations.css";

function Filters({ filters, setFilters, t }) {
  const api = useApi();
  const [projects, setProjects] = useState([]);
  useEffect(() => { api.get("/projects", { params: { page_size: 100 } }).then((r) => setProjects(r.data.data)).catch(() => setProjects([])); }, [api]);
  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value, page: 1 }));
  return (
    <div className="filters" data-testid="investigation-filters">
      <label className="field"><span>{t("invFilterStatus")}</span>
        <select value={filters.investigation_status} onChange={set("investigation_status")} data-testid="investigation-status-filter">
          <option value="">{t("projAnyStatus")}</option>
          {INV_STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
        </select>
      </label>
      <label className="field"><span>{t("rqColProject")}</span>
        <select value={filters.project_id} onChange={set("project_id")} data-testid="investigation-project-filter">
          <option value="">{t("invAllProjects")}</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.source_project_id} — {p.title}</option>)}
        </select>
      </label>
    </div>
  );
}

function Row({ i, t }) {
  return (
    <tr data-testid={`investigation-row-${i.id}`}>
      <td><Link to={`/investigations/${i.id}`} className="row-link" data-testid={`investigation-link-${i.id}`}>{i.title}</Link>
        <div className="mono small muted">{i.id}</div></td>
      <td>{i.project?.title}<div className="mono small muted">{i.project?.source_project_id} · {i.project?.district_name}</div></td>
      <td><Tag tone={invStatusTone(i.investigation_status)}>{humanize(i.investigation_status)}</Tag></td>
      <td>{i.outcome ? <Tag tone={outcomeTone(i.outcome)}>{humanize(i.outcome)}</Tag> : <span className="muted small">{t("invPending")}</span>}</td>
      <td className="small">{i.assigned_reviewer?.display_name || i.assigned_reviewer?.email || <span className="muted">{t("projUnassigned")}</span>}</td>
      <td className="small">{formatDateTime(i.opened_at)}</td>
    </tr>
  );
}

export default function InvestigationsPage() {
  const api = useApi();
  const can = useCan();
  const { t } = useLang();
  const [filters, setFilters] = useState({ investigation_status: "", project_id: "", page: 1 });
  const [state, setState] = useState({ items: null, meta: null, error: null });

  const allowed = can("investigation.view");
  const load = useCallback(() => {
    if (!allowed) return;
    const params = { page: filters.page, page_size: 20 };
    if (filters.investigation_status) params.investigation_status = filters.investigation_status;
    if (filters.project_id) params.project_id = filters.project_id;
    api.get("/investigations", { params })
      .then((r) => setState({ items: r.data.data, meta: r.data.meta, error: null }))
      .catch((e) => setState({ items: [], meta: null, error: errorMessage(e) }));
  }, [api, filters, allowed]);
  useEffect(load, [load]);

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
