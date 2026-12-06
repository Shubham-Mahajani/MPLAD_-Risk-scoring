import { memo, useCallback, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Plus, RotateCcw, Search } from "lucide-react";
import { invalidate, useDebounced, useFetch, usePrefetch, useUrlFilters } from "../../shared/hooks";
import {
  DataTable, Empty, ErrorNote, FilterBar, FormField, Modal, Money, PageHeader, Pager, Skeleton, StatusPill, Tag, TopProgress, humanize,
} from "../../shared/ui";
import { useCan, useMe, scopeIds } from "../../app/MeContext";
import { PROJECT_STATUSES } from "./statuses";
import RecommendationForm from "./RecommendationForm";
import "./projects.css";

// Filter-option overview (categories, agencies, IA districts): fetched once per user per session.
const overviewMemo = { userId: null, data: null };

const INITIAL = { q: "", district_id: "", project_status: "", category: "", page: 1 };

const ProjectRow = memo(function ProjectRow({ p, restricted, onPrefetch }) {
  return (
    <tr data-testid={`project-row-${p.source_project_id}`}>
      <td className="mono small">{p.source_project_id}</td>
      <td className="proj-title-cell">
        <Link to={`/projects/${p.id}`} className="row-link" onMouseEnter={() => onPrefetch(p.id)} onFocus={() => onPrefetch(p.id)} data-testid={`project-link-${p.source_project_id}`}>{p.title}</Link>
        {p.is_synthetic && <> <Tag tone="warn">Synthetic</Tag></>}
      </td>
      <td>{p.district_name}</td>
      <td>{p.category || <span className="muted">—</span>}</td>
      {!restricted && <td className="right"><Money value={p.sanctioned_amount} /></td>}
      <td><StatusPill status={p.project_status}>{humanize(p.project_status)}</StatusPill></td>
      {!restricted && <td>{p.implementing_agency_name || <span className="muted">Unassigned</span>}</td>}
    </tr>
  );
});

export default function ProjectsPage() {
  const can = useCan();
  const { me } = useMe();
  const navigate = useNavigate();
  const restricted = me.role === "PLATFORM_ADMIN";
  const isAgency = me.role === "IMPLEMENTING_AGENCY";
  const [filters, setFilters] = useUrlFilters(INITIAL);
  const [agency, setAgency] = useState("");
  const [showForm, setShowForm] = useState(false);
  const prefetch = usePrefetch();
  const onPrefetch = useCallback((id) => prefetch(`/projects/${id}`), [prefetch]);

  const jur = useFetch("/jurisdictions", { jurisdiction_type: "DISTRICT" });
  const allDistricts = useMemo(() => jur.data || [], [jur.data]);
  // One look at the permitted register to derive filter options (categories, agencies, IA districts).
  // Skipped for PLATFORM_ADMIN: every /projects call writes an ADMIN_SUPPORT_ACCESS audit event.
  const memoHit = overviewMemo.userId === me.id ? overviewMemo.data : null;
  const ov = useFetch("/projects", { page_size: 100 }, { enabled: !restricted && !memoHit });
  if (!restricted && ov.data && !memoHit) { overviewMemo.userId = me.id; overviewMemo.data = ov.data; }
  const overview = useMemo(() => (restricted ? [] : memoHit || ov.data || []), [restricted, memoHit, ov.data]);

  const districts = useMemo(() => {
    if (isAgency) {
      const ids = new Set(overview.map((p) => p.district_id).filter(Boolean));
      return allDistricts.filter((d) => ids.has(d.id));
    }
    const scope = scopeIds(me);
    const scoped = ["MP_OFFICE", "DISTRICT_AUTHORITY", "DISTRICT_AUDITOR"].includes(me.role);
    return scoped ? allDistricts.filter((d) => scope.has(d.id) || scope.has(d.parent_jurisdiction_id)) : allDistricts;
  }, [allDistricts, overview, me, isAgency]);

  const categories = useMemo(() => [...new Set(overview.map((p) => p.category).filter(Boolean))].sort(), [overview]);
  const agencies = useMemo(() => [...new Set(overview.map((p) => p.implementing_agency_name).filter(Boolean))].sort(), [overview]);

  const dq = useDebounced(filters.q, 300);
  const q = useFetch("/projects", { ...filters, q: dq, page_size: 20 });
  const error = q.error;
  const result = useMemo(() => (q.data ? { data: q.data, meta: q.meta } : null), [q.data, q.meta]);
  const loading = q.loading;

  const set = (k) => (e) => setFilters({ [k]: e.target.value });
  const dirty = filters.q !== "" || filters.district_id !== "" || filters.project_status !== "" || filters.category !== "" || agency !== "";
  const rows = result ? result.data.filter((p) => !agency || p.implementing_agency_name === agency) : [];

  return (
    <div className="page" data-testid="projects-page">
      <PageHeader kicker="Register" title="Projects you are permitted to see">
        {can("project.create_recommendation") && (
          <button className="btn btn-primary" onClick={() => setShowForm(true)} data-testid="new-recommendation-btn">
            <Plus size={15} /> New recommendation
          </button>
        )}
      </PageHeader>

      <Modal open={showForm} onClose={() => setShowForm(false)} title="Recommend a work" size="lg" testId="recommendation-modal">
        <RecommendationForm districts={districts.length ? districts : allDistricts}
          onDone={(created) => { invalidate("/projects"); invalidate("/dashboard"); setShowForm(false); navigate(`/projects/${created.id}`, { state: { created: true } }); }} />
      </Modal>

      <FilterBar testId="project-filters"
        actions={dirty && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setFilters({ q: "", district_id: "", project_status: "", category: "" }); setAgency(""); }} data-testid="project-filters-reset">
            <RotateCcw size={13} /> Reset
          </button>
        )}>
        <div className="field grow">
          <label className="field-label" htmlFor="proj-q">Search</label>
          <div className="input-icon">
            <Search size={14} aria-hidden="true" />
            <input id="proj-q" value={filters.q} onChange={set("q")} placeholder="Title or source project ID" data-testid="project-search-input" />
          </div>
        </div>
        <FormField label="District" htmlFor="proj-district">
          <select id="proj-district" value={filters.district_id} onChange={set("district_id")} data-testid="project-district-filter">
            <option value="">{isAgency ? "All my districts" : "All permitted"}</option>
            {districts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </FormField>
        <FormField label="Status" htmlFor="proj-status">
          <select id="proj-status" value={filters.project_status} onChange={set("project_status")} data-testid="project-status-filter">
            <option value="">Any status</option>
            {PROJECT_STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
          </select>
        </FormField>
        {(!restricted || filters.category) && (
          <FormField label="Category" htmlFor="proj-category">
            <select id="proj-category" value={filters.category} onChange={set("category")} data-testid="project-category-filter">
              <option value="">Any category</option>
              {(categories.includes(filters.category) || !filters.category ? categories : [...categories, filters.category]).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </FormField>
        )}
        {!restricted && agencies.length > 0 && (
          <FormField label="Agency (this page)" htmlFor="proj-agency">
            <select id="proj-agency" value={agency} onChange={(e) => setAgency(e.target.value)} data-testid="project-agency-filter">
              <option value="">Any agency</option>
              {agencies.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </FormField>
        )}
      </FilterBar>

      <div aria-live="polite">
        <ErrorNote error={error} testId="projects-error" />
        <TopProgress active={q.isValidating && !!result} />
        {loading && !result && <Skeleton lines={6} height={44} testId="projects-loading" />}
      </div>

      {result && rows.length === 0 && (
        <Empty title={dirty ? "No projects match these filters" : "No projects in your scope yet"}>
          {dirty ? "Try clearing a filter or searching by a different title or source ID." : "Imported or recommended projects you are permitted to see will appear here."}
        </Empty>
      )}
      {result && rows.length > 0 && (
        <>
          <div className="proj-list-meta"><span>{result.meta.total} project{result.meta.total === 1 ? "" : "s"} in scope</span></div>
          <DataTable caption="Projects register" testId="projects-table-wrap">
            <thead>
              <tr>
                <th>Source ID</th><th>Title</th><th>District</th><th>Category</th>
                {!restricted && <th className="right">Sanctioned</th>}
                <th>Status</th>
                {!restricted && <th>Implementing agency</th>}
              </tr>
            </thead>
            <tbody data-testid="projects-table">
              {rows.map((p) => <ProjectRow key={p.id} p={p} restricted={restricted} onPrefetch={onPrefetch} />)}
            </tbody>
          </DataTable>
        </>
      )}
      {result && <Pager meta={result.meta} onPage={(page) => setFilters({ page })} />}
    </div>
  );
}
