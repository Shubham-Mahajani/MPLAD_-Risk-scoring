import { memo, useCallback, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Plus, RotateCcw, Search } from "lucide-react";
import { invalidate, useDebounced, useFetch, usePrefetch, useUrlFilters } from "../../shared/hooks";
import {
  DataTable, Empty, ErrorNote, FilterBar, FormField, Modal, MoneyCompact, PageHeader, Pager, Skeleton, StatusPill, TopProgress, Select } from "../../shared/ui";
import { useCan, useMe, scopeIds } from "../../app/MeContext";
import { useLang } from "../../app/lang";
import { labelProjectStatus } from "../../shared/constants";
import { PROJECT_STATUSES, shortAgencyName } from "./statuses";
import RecommendationForm from "./RecommendationForm";
import "./projects.css";

// Filter-option facets (districts, categories, agencies): fetched once per user per session on the first /projects request.
const facetsMemo = { userId: null, data: null };

// Column widths (percent; table-layout is fixed so these are the truth). Title is the row-height driver.
const FULL_COLS = [{ width: "11%" }, { width: "26%" }, { width: "12%" }, { width: "10%" }, { width: "10%", align: "right" }, { width: "15%" }, { width: "16%" }];
const RESTRICTED_COLS = [{ width: "14%" }, { width: "36%" }, { width: "16%" }, { width: "15%" }, { width: "19%" }];

const INITIAL = { q: "", district_id: "", project_status: "", category: "", page: 1 };

const ProjectRow = memo(function ProjectRow({ p, restricted, onPrefetch, onOpen, lang, t }) {
  const agencyFull = p.implementing_agency_name;
  return (
    <tr className="proj-row" data-testid={`project-row-${p.source_project_id}`} onClick={(e) => { if (!e.target.closest("a, button, abbr")) onOpen(p.id); }}>
      <td className="mono small proj-col-id" title={p.source_project_id}>{p.source_project_id}</td>
      <td className="proj-title-cell">
        <Link to={`/projects/${p.id}`} className="row-link proj-title-link" title={p.title} onMouseEnter={() => onPrefetch(p.id)} onFocus={() => onPrefetch(p.id)} data-testid={`project-link-${p.source_project_id}`}>{p.title}</Link>
        {p.category && <span className="proj-title-sub">{p.category}</span>}
      </td>
      <td className="proj-ellipsis" title={p.district_name}>{p.district_name}</td>
      <td className="proj-ellipsis proj-col-cat" title={p.category || undefined}>{p.category || <span className="muted">—</span>}</td>
      {!restricted && <td className="right proj-col-amt"><MoneyCompact value={p.sanctioned_amount} /></td>}
      <td className="proj-col-status"><StatusPill status={p.project_status}>{labelProjectStatus(p.project_status, lang)}</StatusPill></td>
      {!restricted && (
        <td className="proj-col-agency">
          {agencyFull
            ? <span className="proj-clamp2" title={agencyFull} aria-label={agencyFull}>{shortAgencyName(agencyFull)}</span>
            : <span className="muted proj-unassigned">{t("projUnassigned")}</span>}
        </td>
      )}
    </tr>
  );
});

export default function ProjectsPage() {
  const can = useCan();
  const { me } = useMe();
  const { lang, t } = useLang();
  const navigate = useNavigate();
  const restricted = me.role === "PLATFORM_ADMIN";
  const isAgency = me.role === "IMPLEMENTING_AGENCY";
  const [filters, setFilters] = useUrlFilters(INITIAL);
  const [agency, setAgency] = useState("");
  const [showForm, setShowForm] = useState(false);
  const prefetch = usePrefetch();
  const onOpen = useCallback((id) => navigate(`/projects/${id}`), [navigate]);
  const onPrefetch = useCallback((id) => prefetch(`/projects/${id}`), [prefetch]);

  const [wantFacets] = useState(() => !restricted && !(facetsMemo.userId === me.id && facetsMemo.data));
  const dq = useDebounced(filters.q, 300);
  const q = useFetch("/projects", { ...filters, q: dq, page_size: 20, include_facets: wantFacets ? 1 : undefined });
  if (!restricted && q.meta?.facets) {
    facetsMemo.userId = me.id;
    facetsMemo.data = q.meta.facets;
  }
  const facets = !restricted ? (q.meta?.facets || (facetsMemo.userId === me.id ? facetsMemo.data : null)) : null;

  const jur = useFetch("/jurisdictions", { jurisdiction_type: "DISTRICT" }, { enabled: restricted || showForm || (!facets && q.data != null) });
  const allDistricts = useMemo(() => jur.data || [], [jur.data]);

  const districts = useMemo(() => {
    if (facets?.districts) return facets.districts;
    if (isAgency) return [];
    const scope = scopeIds(me);
    const scoped = ["MP_OFFICE", "DISTRICT_AUTHORITY", "DISTRICT_AUDITOR"].includes(me.role);
    return scoped ? allDistricts.filter((d) => scope.has(d.id) || scope.has(d.parent_jurisdiction_id)) : allDistricts;
  }, [facets, allDistricts, me, isAgency]);

  const categories = useMemo(() => facets?.categories || [], [facets]);
  const agencies = useMemo(() => facets?.agencies || [], [facets]);

  const error = q.error;
  const result = useMemo(() => (q.data ? { data: q.data, meta: q.meta } : null), [q.data, q.meta]);
  const loading = q.loading;

  const set = (k) => (e) => setFilters({ [k]: e.target.value });
  const dirty = filters.q !== "" || filters.district_id !== "" || filters.project_status !== "" || filters.category !== "" || agency !== "";
  const rows = result ? result.data.filter((p) => !agency || p.implementing_agency_name === agency) : [];

  return (
    <div className="page" data-testid="projects-page">
      <PageHeader kicker={t("projKicker")} title={t("projTitle")}>
        {can("project.create_recommendation") && (
          <button className="btn btn-primary" onClick={() => setShowForm(true)} data-testid="new-recommendation-btn">
            <Plus size={15} /> {t("projNewRecBtn")}
          </button>
        )}
      </PageHeader>

      <Modal open={showForm} onClose={() => setShowForm(false)} title={t("projRecommendModalTitle")} size="lg" testId="recommendation-modal">
        <RecommendationForm districts={allDistricts.length ? allDistricts : districts}
          onDone={(created) => { facetsMemo.data = null; invalidate("/projects"); invalidate("/dashboard"); setShowForm(false); navigate(`/projects/${created.id}`, { state: { created: true } }); }} />
      </Modal>

      <FilterBar testId="project-filters"
        actions={dirty && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setFilters({ q: "", district_id: "", project_status: "", category: "" }); setAgency(""); }} data-testid="project-filters-reset">
            <RotateCcw size={13} /> {t("projReset")}
          </button>
        )}>
        <div className="field grow">
          <label className="field-label" htmlFor="proj-q">{t("search")}</label>
          <div className="input-icon">
            <Search size={14} aria-hidden="true" />
            <input id="proj-q" value={filters.q} onChange={set("q")} placeholder={t("projSearchPlaceholder")} data-testid="project-search-input" />
          </div>
        </div>
        <FormField label={t("projDistrictFilter")} htmlFor="proj-district">
          <Select id="proj-district" value={filters.district_id} onChange={set("district_id")} data-testid="project-district-filter">
            <option value="">{isAgency ? t("projAllMyDistricts") : t("projAllPermitted")}</option>
            {districts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </FormField>
        <FormField label={t("projStatusFilter")} htmlFor="proj-status">
          <Select id="proj-status" value={filters.project_status} onChange={set("project_status")} data-testid="project-status-filter">
            <option value="">{t("projAnyStatus")}</option>
            {PROJECT_STATUSES.map((s) => <option key={s} value={s}>{labelProjectStatus(s, lang)}</option>)}
          </Select>
        </FormField>
        {(!restricted || filters.category) && (
          <FormField label={t("projCategoryFilter")} htmlFor="proj-category">
            <Select id="proj-category" value={filters.category} onChange={set("category")} data-testid="project-category-filter">
              <option value="">{t("projAnyCategory")}</option>
              {(categories.includes(filters.category) || !filters.category ? categories : [...categories, filters.category]).map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
          </FormField>
        )}
        {!restricted && agencies.length > 0 && (
          <FormField label={t("projAgencyFilter")} htmlFor="proj-agency">
            <Select id="proj-agency" value={agency} onChange={(e) => setAgency(e.target.value)} data-testid="project-agency-filter">
              <option value="">{t("projAnyAgency")}</option>
              {agencies.map((a) => <option key={a} value={a}>{a}</option>)}
            </Select>
          </FormField>
        )}
      </FilterBar>

      <div aria-live="polite">
        <ErrorNote error={error} testId="projects-error" />
        <TopProgress active={q.isValidating && !!result} />
        {loading && !result && <Skeleton lines={6} height={44} testId="projects-loading" />}
      </div>

      {result && rows.length === 0 && (
        <Empty title={dirty ? t("projEmptyMatchTitle") : t("projEmptyScopeTitle")}>
          {dirty ? t("projEmptyMatchBody") : t("projEmptyScopeBody")}
        </Empty>
      )}
      {result && rows.length > 0 && (
        <>
          <div className="proj-list-meta"><span>{t("projCountInScope", { n: result.meta.total, unit: t(result.meta.total === 1 ? "mapProjectSingle" : "mapProjectPlural") })}</span></div>
          <DataTable caption={t("projTableCaption")} testId="projects-table-wrap" className="proj-table" sticky columns={restricted ? RESTRICTED_COLS : FULL_COLS}>
            <thead>
              <tr>
                <th>{t("projColSourceId")}</th><th>{t("projColTitle")}</th><th>{t("projColDistrict")}</th><th className="proj-col-cat">{t("projColCategory")}</th>
                {!restricted && <th className="right">{t("projColSanctioned")}</th>}
                <th>{t("projColStatus")}</th>
                {!restricted && <th title={t("projColAgency")}>{t("projColAgencyShort")}</th>}
              </tr>
            </thead>
            <tbody data-testid="projects-table">
              {rows.map((p) => <ProjectRow key={p.id} p={p} restricted={restricted} onPrefetch={onPrefetch} onOpen={onOpen} lang={lang} t={t} />)}
            </tbody>
          </DataTable>
        </>
      )}
      {result && <Pager meta={result.meta} onPage={(page) => setFilters({ page })} />}
    </div>
  );
}
