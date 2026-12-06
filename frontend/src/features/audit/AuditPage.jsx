import { Fragment, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronRight, ShieldCheck } from "lucide-react";
import { useDebounced, useFetch, useUrlFilters } from "../../shared/hooks";
import { Card, DataTable, Empty, ErrorNote, FilterBar, PageHeader, Pager, Select, Skeleton, TopProgress, formatDateTime, humanize } from "../../shared/ui";
import { AUDIT_ACTION_OPTIONS, ROLE_LABELS, auditActionLabel } from "../../shared/constants";
import { useMe } from "../../app/MeContext";
import "./audit.css";

// Every action emitted by backend ledger.record(...) is in AUDIT_ACTION_OPTIONS (shared/constants.js).
// Investigation/evidence actions are not emitted by the backend yet; add them here when they appear.
const EXTRA_ACTIONS = [];
const OPTIONS = [...AUDIT_ACTION_OPTIONS, ...EXTRA_ACTIONS.map((a) => ({ value: a, label: auditActionLabel(a) }))];

const ENTITY_LINKS = {
  project: (id) => `/projects/${id}`,
  ingestion_batch: (id) => `/ingestion/${id}`,
  investigation: (id) => `/investigations/${id}`,
};

function EntityCell({ type, id }) {
  const href = id && ENTITY_LINKS[type]?.(id);
  return (
    <>
      <span className="small">{humanize(type || "")}</span>{" "}
      {id && (href
        ? <Link className="mono small" to={href} onClick={(e) => e.stopPropagation()}>{id}</Link>
        : <span className="mono small muted">{id}</span>)}
    </>
  );
}

export default function AuditPage() {
  const { me } = useMe() || {};
  const [f, setF] = useUrlFilters({ action: "", page: 1 });
  const { action, page } = f;
  const [search, setSearch] = useState("");
  const dSearch = useDebounced(search, 300);
  const [open, setOpen] = useState(null);
  const q = useFetch("/audit-events", { page, page_size: 25, action });
  const error = q.error;
  const result = useMemo(() => (q.data ? { data: q.data, meta: q.meta } : null), [q.data, q.meta]);

  const rows = useMemo(() => {
    const qs = dSearch.trim().toLowerCase();
    if (!result) return [];
    if (!qs) return result.data;
    return result.data.filter((e) => [e.actor_email, e.actor_user_id, e.entity_type, e.entity_id, e.action, auditActionLabel(e.action)].some((v) => (v || "").toLowerCase().includes(qs)));
  }, [result, dSearch]);

  const scopeNote = me?.role === "PLATFORM_ADMIN"
    ? "As a platform administrator you see all events in this environment."
    : "You see only events within your own scope (your jurisdictions or agency, plus your own actions).";

  return (
    <div className="page" data-testid="audit-page">
      <PageHeader kicker="Append-only ledger" title="Audit trail" />
      <p className="muted small audit-note" data-testid="audit-scope-note"><ShieldCheck size={15} aria-hidden="true" />
        <span>Each event stores a SHA-256 of its content, chained to the previous event, and cannot be edited or deleted through the application. {scopeNote}{me?.role ? ` Signed in as ${ROLE_LABELS[me.role] || humanize(me.role)}.` : ""}</span></p>
      <FilterBar testId="audit-filters">
        <label className="field"><span className="field-label">Action</span>
          <Select value={action} onChange={(e) => { setF({ action: e.target.value }); setOpen(null); }} data-testid="audit-action-filter"
            options={OPTIONS} placeholder="All actions" />
        </label>
        <label className="field grow"><span className="field-label">Search this page</span>
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Actor, entity or action" data-testid="audit-search" />
        </label>
      </FilterBar>
      <ErrorNote error={error} />
      <TopProgress active={q.isValidating && !!result} />
      {!result && !error && <Skeleton lines={6} height={40} />}
      {result && result.data.length === 0 && <Empty title="No events visible to you yet">Events appear here as people sign in, import data and update projects.</Empty>}
      {result && result.data.length > 0 && rows.length === 0 && <Empty title="No events match your search on this page" testId="audit-no-match">Clear the search or move to another page.</Empty>}
      {rows.length > 0 && (
        <Card flush>
          <DataTable compact responsive="scroll" caption="Audit events" testId="audit-table-wrap">
            <thead><tr><th><span className="sr-only">Expand</span></th><th className="right">#</th><th>When</th><th>Actor</th><th>Action</th><th>Entity</th><th>Event hash</th></tr></thead>
            <tbody>
              {rows.map((e) => {
                const isOpen = open === e.id;
                return (
                  <Fragment key={e.id}>
                    <tr className="clickable" onClick={() => setOpen(isOpen ? null : e.id)} data-testid={`audit-row-${e.sequence}`}>
                      <td>
                        <button type="button" className="audit-toggle" aria-expanded={isOpen} aria-label={`${isOpen ? "Hide" : "Show"} details for event ${e.sequence}`}
                          onClick={(ev) => { ev.stopPropagation(); setOpen(isOpen ? null : e.id); }} data-testid={`audit-toggle-${e.sequence}`}>
                          {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        </button>
                      </td>
                      <td className="right num">{e.sequence}</td>
                      <td>{formatDateTime(e.occurred_at)}</td>
                      <td>{e.actor_email || (e.actor_user_id ? <span className="mono small">{e.actor_user_id}</span> : <span className="muted">System</span>)}</td>
                      <td><span className="audit-action">{auditActionLabel(e.action)}</span><span className="mono audit-action-raw">{e.action}</span></td>
                      <td><EntityCell type={e.entity_type} id={e.entity_id} /></td>
                      <td className="mono small hash" title={e.event_hash}>{e.event_hash.slice(0, 16)}…</td>
                    </tr>
                    {isOpen && (
                      <tr className="expand"><td colSpan={7}>
                        <p className="kicker">Event details</p>
                        <pre className="mono small audit-meta" data-testid="audit-event-detail">{JSON.stringify({ request_id: e.request_id, metadata: e.metadata, previous_event_hash: e.previous_event_hash, event_hash: e.event_hash }, null, 2)}</pre>
                      </td></tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </DataTable>
        </Card>
      )}
      {result && <Pager meta={result.meta} onPage={(p) => { setF({ page: p }); setOpen(null); }} />}
    </div>
  );
}
