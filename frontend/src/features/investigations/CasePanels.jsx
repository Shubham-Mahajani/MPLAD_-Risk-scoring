import { useState } from "react";
import { errorMessage, useApi } from "../../shared/api";
import { ErrorNote, Tag, formatDateTime, humanize, Select } from "../../shared/ui";
import { useCan, useMe } from "../../app/MeContext";
import { NOTE_TYPES, OUTCOMES, invStatusTone, outcomeTone } from "./labels";

function useSubmit(onDone) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try { await fn(); onDone?.(); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };
  return { busy, error, run };
}

export function StatusActions({ inv, onDone }) {
  const api = useApi();
  const [reason, setReason] = useState("");
  const { busy, error, run } = useSubmit(() => { setReason(""); onDone(); });
  const next = inv.allowed_transitions.filter((s) => s !== "CLOSED");
  if (!next.length) return null;
  const go = (to) => run(() => api.patch(`/investigations/${inv.id}/status`, { to_status: to, reason }));
  return (
    <div className="panel" data-testid="status-actions">
      <h2 className="panel-title">Move case</h2>
      <div className="inv-actions">
        <label className="field"><span>Reason (required)</span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} data-testid="status-reason-input" /></label>
        {next.map((s) => (
          <button key={s} className="btn btn-ghost" disabled={busy || reason.trim().length < 3} onClick={() => go(s)} data-testid={`status-to-${s}-btn`}>
            → {humanize(s)}
          </button>
        ))}
      </div>
      <p className="small muted">Closing happens only by recording a human outcome below.</p>
      <ErrorNote error={error} testId="status-error" />
    </div>
  );
}

export function AssignReviewer({ inv, onDone }) {
  const api = useApi();
  const { me } = useMe();
  const [reviewer, setReviewer] = useState("");
  const { busy, error, run } = useSubmit(() => { setReviewer(""); onDone(); });
  const assign = (id) => run(() => api.patch(`/investigations/${inv.id}/assign`, { assigned_reviewer_id: id }));
  return (
    <div className="panel" data-testid="assign-reviewer-panel">
      <h2 className="panel-title">Reviewer</h2>
      <p className="small">{inv.assigned_reviewer ? <>Assigned to <strong data-testid="assigned-reviewer-name">{inv.assigned_reviewer.display_name || inv.assigned_reviewer.email}</strong></> : <span className="muted">No reviewer assigned.</span>}</p>
      <div className="inv-actions">
        <label className="field"><span>Reviewer user ID (District Auditor in scope)</span>
          <input value={reviewer} onChange={(e) => setReviewer(e.target.value)} placeholder="usr_…" data-testid="assign-reviewer-input" /></label>
        <button className="btn btn-ghost" disabled={busy || !reviewer.trim()} onClick={() => assign(reviewer.trim())} data-testid="assign-reviewer-btn">Assign</button>
        {me?.id !== inv.assigned_reviewer_id && <button className="btn btn-ghost" disabled={busy} onClick={() => assign(me.id)} data-testid="assign-self-btn">Assign to me</button>}
      </div>
      <ErrorNote error={error} testId="assign-reviewer-error" />
    </div>
  );
}

export function NotesTimeline({ inv, evidence, onDone }) {
  const api = useApi();
  const can = useCan();
  const [form, setForm] = useState({ note_type: "REVIEW_NOTE", note_text: "", evidence_refs: [] });
  const { busy, error, run } = useSubmit(() => { setForm({ note_type: "REVIEW_NOTE", note_text: "", evidence_refs: [] }); onDone(); });
  const toggle = (id) => setForm((f) => ({ ...f, evidence_refs: f.evidence_refs.includes(id) ? f.evidence_refs.filter((x) => x !== id) : [...f.evidence_refs, id] }));
  const submit = (e) => { e.preventDefault(); run(() => api.post(`/investigations/${inv.id}/notes`, form)); };
  return (
    <section className="section" data-testid="notes-section">
      <h2 className="section-title">Notes & information requests<span className="count">{inv.notes.length}</span></h2>
      <ol className="inv-timeline" data-testid="notes-timeline">
        {inv.notes.map((n) => (
          <li key={n.id} className={n.note_type === "SYSTEM_TRANSITION" ? "system" : ""} data-testid={`note-${n.id}`}>
            <div className="inv-note-meta"><Tag tone={n.note_type === "SYSTEM_TRANSITION" ? "muted" : "info"}>{humanize(n.note_type)}</Tag>
              <span>{n.author?.display_name || n.author?.email}</span><span>{formatDateTime(n.created_at)}</span></div>
            <div className="inv-note-text">{n.note_text}</div>
            {n.evidence_refs?.length > 0 && <div className="mono small muted">Evidence: {n.evidence_refs.join(", ")}</div>}
          </li>
        ))}
      </ol>
      {can("investigation.note") && inv.investigation_status !== "CLOSED" && (
        <form className="panel form-grid" onSubmit={submit} data-testid="note-form">
          <label className="field"><span>Type</span>
            <Select value={form.note_type} onChange={(e) => setForm((f) => ({ ...f, note_type: e.target.value }))} data-testid="note-type-select">
              {NOTE_TYPES.map((t) => <option key={t} value={t}>{humanize(t)}</option>)}
            </Select></label>
          <div />
          <label className="field span-2"><span>Note</span>
            <textarea required rows={3} maxLength={10000} value={form.note_text} onChange={(e) => setForm((f) => ({ ...f, note_text: e.target.value }))} data-testid="note-text-input" /></label>
          {evidence.length > 0 && (
            <fieldset className="field span-2"><span>Cite evidence</span>
              <div className="btn-row">{evidence.map((ev) => (
                <label key={ev.id} className="small"><input type="checkbox" checked={form.evidence_refs.includes(ev.id)} onChange={() => toggle(ev.id)} data-testid={`note-evidence-${ev.id}`} /> {ev.original_filename}</label>
              ))}</div>
            </fieldset>
          )}
          <div className="span-2"><ErrorNote error={error} testId="note-error" /></div>
          <div className="span-2 actions"><button className="btn btn-primary" disabled={busy} data-testid="note-submit-btn">{busy ? "Saving…" : "Add note"}</button></div>
        </form>
      )}
    </section>
  );
}

export function StatusHistory({ rows }) {
  return (
    <section className="section" data-testid="status-history-section">
      <h2 className="section-title">Status history<span className="count">{rows.length}</span></h2>
      <div className="table-wrap"><table className="table compact" data-testid="status-history-table">
        <thead><tr><th>When</th><th>From</th><th>To</th><th>Reason</th></tr></thead>
        <tbody>{rows.map((h) => (
          <tr key={h.id}><td className="small"><span className="cell-text-2">{formatDateTime(h.changed_at)}</span></td><td><span className="cell-text-2">{h.from_status ? humanize(h.from_status) : "—"}</span></td>
            <td><Tag tone={invStatusTone(h.to_status)}>{humanize(h.to_status)}</Tag></td><td className="small"><span className="cell-text-3" title={h.reason || undefined}>{h.reason}</span></td></tr>
        ))}</tbody>
      </table></div>
    </section>
  );
}

export function OutcomePanel({ inv, onDone }) {
  const api = useApi();
  const can = useCan();
  const [form, setForm] = useState({ outcome: "", decision_rationale: "", follow_up_actions: "" });
  const { busy, error, run } = useSubmit(onDone);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  if (inv.investigation_status === "CLOSED") {
    return (
      <div className="panel outcome-closed" data-testid="outcome-recorded">
        <h2 className="panel-title">Human outcome</h2>
        <Tag tone={outcomeTone(inv.outcome)} testId="outcome-tag">{humanize(inv.outcome)}</Tag>
        <p className="inv-note-text" data-testid="outcome-rationale">{inv.decision_rationale}</p>
        {inv.follow_up_actions && <p className="small"><strong>Follow-up:</strong> {inv.follow_up_actions}</p>}
        <p className="small muted">Closed {formatDateTime(inv.closed_at)}. The project's own status is unchanged by this outcome.</p>
      </div>
    );
  }
  if (!can("investigation.outcome")) return null;
  const submit = (e) => { e.preventDefault(); run(() => api.post(`/investigations/${inv.id}/outcome`, form)); };
  return (
    <form className="panel form-grid" onSubmit={submit} data-testid="outcome-form">
      <h2 className="panel-title span-2">Record outcome & close</h2>
      <label className="field span-2"><span>Outcome</span>
        <Select required value={form.outcome} onChange={set("outcome")} data-testid="outcome-select">
          <option value="">Select outcome</option>
          {OUTCOMES.map((o) => <option key={o} value={o}>{humanize(o)}</option>)}
        </Select></label>
      <label className="field span-2"><span>Decision rationale (min. 10 characters)</span>
        <textarea required minLength={10} rows={4} value={form.decision_rationale} onChange={set("decision_rationale")} data-testid="outcome-rationale-input" /></label>
      <label className="field span-2"><span>Follow-up actions</span>
        <textarea rows={2} value={form.follow_up_actions} onChange={set("follow_up_actions")} data-testid="outcome-followup-input" /></label>
      <div className="span-2"><ErrorNote error={error} testId="outcome-error" /></div>
      <div className="span-2 actions"><button className="btn btn-primary" disabled={busy} data-testid="outcome-submit-btn">{busy ? "Recording…" : "Record outcome"}</button></div>
    </form>
  );
}
