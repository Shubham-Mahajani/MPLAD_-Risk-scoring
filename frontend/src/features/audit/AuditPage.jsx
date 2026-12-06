import { Fragment, useCallback, useEffect, useState } from "react";
import { errorMessage, useApi } from "../../shared/api";
import { Empty, ErrorNote, PageHeader, Pager, Spinner, formatDateTime } from "../../shared/ui";

const ACTIONS = ["", "USER_FIRST_SIGN_IN", "USER_ACCESS_UPDATED", "INGESTION_PREVIEWED", "INGESTION_CONFIRMED",
  "PROJECT_RECOMMENDED", "PROJECT_AGENCY_ASSIGNED", "ADMIN_SUPPORT_ACCESS", "USER_BOOTSTRAP_ADMIN"];

export default function AuditPage() {
  const api = useApi();
  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(null);

  const load = useCallback(() => {
    api.get("/audit-events", { params: { page, page_size: 25, ...(action ? { action } : {}) } })
      .then((r) => { setResult(r.data); setError(null); })
      .catch((e) => setError(errorMessage(e)));
  }, [api, page, action]);
  useEffect(load, [load]);

  return (
    <div className="page" data-testid="audit-page">
      <PageHeader kicker="Append-only ledger" title="Audit trail">
        <select value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} data-testid="audit-action-filter">
          {ACTIONS.map((a) => <option key={a} value={a}>{a || "All actions"}</option>)}
        </select>
      </PageHeader>
      <p className="muted small">Each event stores the SHA-256 of its content chained to the previous event. Events cannot be edited or deleted through the application.</p>
      <ErrorNote error={error} />
      {!result && !error && <Spinner />}
      {result && result.data.length === 0 && <Empty title="No events visible to you yet" />}
      {result && result.data.length > 0 && (
        <div className="table-wrap">
          <table className="table compact" data-testid="audit-table">
            <thead><tr><th className="right">#</th><th>When (UTC → local)</th><th>Actor</th><th>Action</th><th>Entity</th><th>Event hash</th></tr></thead>
            <tbody>
              {result.data.map((e) => (
                <Fragment key={e.id}>
                  <tr className="clickable" onClick={() => setOpen(open === e.id ? null : e.id)} data-testid={`audit-row-${e.sequence}`}>
                    <td className="right num">{e.sequence}</td>
                    <td>{formatDateTime(e.occurred_at)}</td>
                    <td>{e.actor_email || <span className="mono small">{e.actor_user_id}</span>}</td>
                    <td className="mono small">{e.action}</td>
                    <td><span className="small">{e.entity_type}</span> <span className="mono small muted">{e.entity_id}</span></td>
                    <td className="mono small hash">{e.event_hash.slice(0, 16)}…</td>
                  </tr>
                  {open === e.id && (
                    <tr className="expand"><td colSpan={6}>
                      <pre className="mono small" data-testid="audit-event-detail">{JSON.stringify({ request_id: e.request_id, metadata: e.metadata, previous_event_hash: e.previous_event_hash, event_hash: e.event_hash }, null, 2)}</pre>
                    </td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {result && <Pager meta={result.meta} onPage={setPage} />}
    </div>
  );
}
