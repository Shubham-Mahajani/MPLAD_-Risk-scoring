import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Plus, Search } from "lucide-react";
import { errorMessage, useApi } from "../../shared/api";
import { Empty, ErrorNote, Money, PageHeader, Pager, Spinner, Tag, humanize } from "../../shared/ui";
import { useCan, useMe, scopeIds } from "../../app/MeContext";
import { PROJECT_STATUSES, statusTone } from "./statuses";
import RecommendationForm from "./RecommendationForm";

function Filters({ filters, setFilters, districts }) {
  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value, page: 1 }));
  return (
    <div className="filters" data-testid="project-filters">
      <label className="field grow">
        <span>Search</span>
        <div className="input-icon">
          <Search size={14} />
          <input value={filters.q} onChange={set("q")} placeholder="Title or source project ID" data-testid="project-search-input" />
        </div>
      </label>
      <label className="field">
        <span>District</span>
        <select value={filters.district_id} onChange={set("district_id")} data-testid="project-district-filter">
          <option value="">All permitted</option>
          {districts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </label>
      <label className="field">
        <span>Status</span>
        <select value={filters.project_status} onChange={set("project_status")} data-testid="project-status-filter">
          <option value="">Any status</option>
          {PROJECT_STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
        </select>
      </label>
    </div>
  );
}

function ProjectRow({ p, restricted }) {
  return (
    <tr data-testid={`project-row-${p.source_project_id}`}>
      <td className="mono small">{p.source_project_id}</td>
      <td><Link to={`/projects/${p.id}`} className="row-link" data-testid={`project-link-${p.source_project_id}`}>{p.title}</Link></td>
      <td>{p.district_name}</td>
      <td>{p.category || <span className="muted">—</span>}</td>
      {!restricted && <td className="right"><Money value={p.sanctioned_amount} /></td>}
      <td><Tag tone={statusTone(p.project_status)}>{humanize(p.project_status)}</Tag></td>
      {!restricted && <td>{p.implementing_agency_name || <span className="muted">Unassigned</span>}</td>}
    </tr>
  );
}

export default function ProjectsPage() {
  const api = useApi();
  const can = useCan();
  const { me } = useMe();
  const navigate = useNavigate();
  const restricted = me.role === "PLATFORM_ADMIN";
  const [filters, setFilters] = useState({ q: "", district_id: "", project_status: "", page: 1 });
  const [districts, setDistricts] = useState([]);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [showForm, setShowForm] = useState(false);

  useEffect(() => {
    api.get("/jurisdictions", { params: { jurisdiction_type: "DISTRICT" } }).then((r) => {
      const scope = scopeIds(me);
      const scoped = ["MP_OFFICE", "DISTRICT_AUTHORITY", "DISTRICT_AUDITOR"].includes(me.role);
      setDistricts(scoped ? r.data.data.filter((d) => scope.has(d.id) || scope.has(d.parent_jurisdiction_id)) : r.data.data);
    }).catch(() => {});
  }, [api, me]);

  const load = useCallback(async () => {
    const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== ""));
    try {
      const r = await api.get("/projects", { params: { ...params, page_size: 20 } });
      setResult(r.data);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [api, filters]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <div className="page" data-testid="projects-page">
      <PageHeader kicker="Register" title="Projects you are permitted to see">
        {can("project.create_recommendation") && (
          <button className="btn btn-primary" onClick={() => setShowForm((s) => !s)} data-testid="new-recommendation-btn">
            <Plus size={15} /> New recommendation
          </button>
        )}
      </PageHeader>
      {showForm && <RecommendationForm districts={districts} onDone={(created) => navigate(`/projects/${created.id}`, { state: { created: true } })} />}
      <Filters filters={filters} setFilters={setFilters} districts={districts} />
      <ErrorNote error={error} />
      {!result && !error && <Spinner />}
      {result && result.data.length === 0 && (
        <Empty title="No projects in your scope yet">Imported or recommended projects you are permitted to see will appear here.</Empty>
      )}
      {result && result.data.length > 0 && (
        <div className="table-wrap">
          <table className="table" data-testid="projects-table">
            <thead>
              <tr><th>Source ID</th><th>Title</th><th>District</th><th>Category</th>{!restricted && <th className="right">Sanctioned</th>}<th>Status</th>{!restricted && <th>Implementing agency</th>}</tr>
            </thead>
            <tbody>{result.data.map((p) => <ProjectRow key={p.id} p={p} restricted={restricted} />)}</tbody>
          </table>
        </div>
      )}
      {result && <Pager meta={result.meta} onPage={(page) => setFilters((f) => ({ ...f, page }))} />}
    </div>
  );
}
