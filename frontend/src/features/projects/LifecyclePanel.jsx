import { useState } from "react";
import { errorMessage, useApi } from "../../shared/api";
import { Badge, Card, ConfirmDialog, ErrorNote, FormField, Select, humanize, useToast } from "../../shared/ui";
import { useCan } from "../../app/MeContext";
import { statusTone } from "./statuses";
import "./lifecycle.css";

const MAX_AMOUNT = 9999999999999.99;

// Map a backend error to inline field errors (keyed by our local names) plus the general error.
function toFormError(err, fields) {
  const e = errorMessage(err);
  const fieldErrors = {};
  (e.details || []).forEach((d) => {
    const raw = Array.isArray(d.loc) ? d.loc[d.loc.length - 1] : String(d.field || "").split(".").pop();
    const key = fields[raw] || raw;
    if (key && !d.allowed) fieldErrors[key] = d.message || d.msg || e.message;
  });
  return { e, fieldErrors };
}

function Radios({ name, value, onChange, options, testId, ...aria }) {
  return (
    <div className="lc-radios" role="radiogroup" data-testid={testId} {...aria}>
      {options.map((o) => (
        <label key={o.value} className={`lc-radio${value === o.value ? " is-on" : ""}`}>
          <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} data-testid={`${testId}-${o.value}`} />
          {o.label}
        </label>
      ))}
    </div>
  );
}

function useAction(api, project, onChanged, toast) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const run = async (method, path, body, fields, successMsg) => {
    setBusy(true); setError(null); setFieldErrors({});
    try {
      await api.request({ method, url: `/projects/${project.id}/${path}`, data: body });
      toast.success(successMsg);
      if (onChanged) onChanged();
      return true;
    } catch (err) {
      const { e, fieldErrors: fe } = toFormError(err, fields);
      setFieldErrors(fe); setError(e);
      return false;
    } finally { setBusy(false); }
  };
  return { busy, error, fieldErrors, run };
}

function ActionError({ error, fieldErrors, testId }) {
  if (!error) return null;
  const allowed = (error.details || []).flatMap((d) => d.allowed || []);
  // Field-level problems are shown inline; show the banner only when there is nothing field-specific.
  if (error.code === "VALIDATION_ERROR" && Object.keys(fieldErrors).length) return null;
  return (
    <div>
      <ErrorNote error={error} testId={testId} />
      {error.code === "INVALID_STATE_TRANSITION" && allowed.length > 0 && (
        <div className="lc-allowed" data-testid={`${testId}-allowed`}>
          <span className="lc-note">Allowed next statuses:</span>
          {allowed.map((s) => <Badge key={s} tone="info">{humanize(s)}</Badge>)}
        </div>
      )}
    </div>
  );
}

function FeasibilityBlock({ project, onChanged, api, toast }) {
  const [decision, setDecision] = useState("");
  const [notes, setNotes] = useState("");
  const [local, setLocal] = useState({});
  const a = useAction(api, project, onChanged, toast);
  const submit = async (e) => {
    e.preventDefault();
    const le = {};
    if (!decision) le.decision = "Choose a decision.";
    if (notes.trim().length < 3) le.notes = "Enter notes of at least 3 characters.";
    setLocal(le);
    if (Object.keys(le).length) return;
    const ok = await a.run("post", "feasibility", { decision, feasibility_notes: notes.trim() },
      { feasibility_notes: "notes" }, decision === "FEASIBLE" ? "Marked feasible. Project is now under feasibility review." : "Recorded as not feasible.");
    if (ok) { setDecision(""); setNotes(""); }
  };
  const err = (k) => local[k] || a.fieldErrors[k];
  return (
    <form className="lc-block" onSubmit={submit} noValidate data-testid="lifecycle-feasibility-form">
      <h3 className="lc-block-title">Feasibility review</h3>
      <p className="lc-block-sub">Record whether the recommended work can be taken up. The decision and notes are written to the audit trail.</p>
      <FormField label="Decision" required error={err("decision")}>
        {(p) => <Radios {...p} name="feas-decision" value={decision} onChange={setDecision} testId="feasibility-decision" aria-label="Feasibility decision"
          options={[{ value: "FEASIBLE", label: "Feasible" }, { value: "NOT_FEASIBLE", label: "Not feasible" }]} />}
      </FormField>
      <FormField label="Notes" required error={err("notes")} hint="At least 3 characters.">
        {(p) => <textarea {...p} rows={3} maxLength={5000} value={notes} onChange={(e) => setNotes(e.target.value)} data-testid="feasibility-notes-input" />}
      </FormField>
      <ActionError error={a.error} fieldErrors={a.fieldErrors} testId="feasibility-error" />
      <div className="lc-actions">
        <button className="btn btn-primary" disabled={a.busy} data-testid="feasibility-submit-btn">{a.busy ? "Saving..." : "Submit review"}</button>
      </div>
    </form>
  );
}

function SanctionBlock({ project, onChanged, api, toast }) {
  const [decision, setDecision] = useState("");
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [local, setLocal] = useState({});
  const [confirm, setConfirm] = useState(false);
  const a = useAction(api, project, onChanged, toast);

  const validate = () => {
    const le = {};
    if (!decision) le.decision = "Choose a decision.";
    if (decision === "SANCTION") {
      const raw = String(amount).trim();
      const n = Number(raw);
      if (raw === "" || !Number.isFinite(n) || n <= 0) le.amount = "Enter a sanctioned amount greater than zero.";
      else if (n > MAX_AMOUNT) le.amount = "Amount is too large.";
      else if (!/^\d+(\.\d{1,2})?$/.test(raw)) le.amount = "Use digits only, with at most two decimal places.";
    }
    if (notes.trim().length < 3) le.notes = "Enter notes of at least 3 characters.";
    setLocal(le);
    return Object.keys(le).length === 0;
  };
  const send = async () => {
    const body = { decision, sanction_notes: notes.trim() };
    if (decision === "SANCTION") body.sanctioned_amount = String(amount).trim();
    const ok = await a.run("post", "sanction", body, { sanction_notes: "notes", sanctioned_amount: "amount" },
      decision === "SANCTION" ? "Project sanctioned." : "Project rejected.");
    setConfirm(false);
    if (ok) { setDecision(""); setAmount(""); setNotes(""); }
  };
  const submit = (e) => {
    e.preventDefault();
    if (!validate()) return;
    if (decision === "REJECT") setConfirm(true); else send();
  };
  const err = (k) => local[k] || a.fieldErrors[k];
  return (
    <form className="lc-block" onSubmit={submit} noValidate data-testid="lifecycle-sanction-form">
      <h3 className="lc-block-title">Sanction decision</h3>
      <p className="lc-block-sub">Feasibility is complete. Sanction the project with an approved amount, or reject it.</p>
      <FormField label="Decision" required error={err("decision")}>
        {(p) => <Radios {...p} name="sanc-decision" value={decision} onChange={setDecision} testId="sanction-decision" aria-label="Sanction decision"
          options={[{ value: "SANCTION", label: "Sanction" }, { value: "REJECT", label: "Reject" }]} />}
      </FormField>
      {decision === "SANCTION" && (
        <FormField label="Sanctioned amount" required error={err("amount")} hint="In rupees, e.g. 2500000 or 2500000.50">
          {(p) => (
            <span className="lc-money"><span aria-hidden="true">₹</span>
              <input {...p} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="sanction-amount-input" />
            </span>
          )}
        </FormField>
      )}
      <FormField label="Notes" required error={err("notes")} hint="At least 3 characters.">
        {(p) => <textarea {...p} rows={3} maxLength={5000} value={notes} onChange={(e) => setNotes(e.target.value)} data-testid="sanction-notes-input" />}
      </FormField>
      <ActionError error={a.error} fieldErrors={a.fieldErrors} testId="sanction-error" />
      <div className="lc-actions">
        <button className={`btn ${decision === "REJECT" ? "btn-danger" : "btn-primary"}`} disabled={a.busy} data-testid="sanction-submit-btn">
          {a.busy ? "Saving..." : decision === "REJECT" ? "Reject project" : "Record decision"}
        </button>
      </div>
      <ConfirmDialog open={confirm} danger busy={a.busy} title="Reject this project?" confirmLabel="Reject project"
        message="Rejection is final for this recommendation and is recorded in the audit trail." onConfirm={send} onCancel={() => setConfirm(false)} testId="sanction-reject-confirm" />
    </form>
  );
}

function StatusBlock({ project, onChanged, api, toast }) {
  const allowed = project.allowed_transitions || [];
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [local, setLocal] = useState({});
  const [confirm, setConfirm] = useState(false);
  const a = useAction(api, project, onChanged, toast);
  const send = async () => {
    const ok = await a.run("patch", "status", { to_status: to, reason: reason.trim() }, { reason: "reason", to_status: "to" },
      `Status changed to ${humanize(to)}.`);
    setConfirm(false);
    if (ok) { setTo(""); setReason(""); }
  };
  const submit = (e) => {
    e.preventDefault();
    const le = {};
    if (!to) le.to = "Choose the next status.";
    if (reason.trim().length < 3) le.reason = "A reason of at least 3 characters is required.";
    setLocal(le);
    if (Object.keys(le).length) return;
    if (to === "CANCELLED") setConfirm(true); else send();
  };
  const err = (k) => local[k] || a.fieldErrors[k];
  return (
    <form className="lc-block" onSubmit={submit} noValidate data-testid="lifecycle-status-form">
      <h3 className="lc-block-title">Change status</h3>
      <p className="lc-block-sub">Only transitions valid from the current status are offered. The reason is recorded in the audit trail.</p>
      <div className="lc-grid">
        <FormField label="Next status" required error={err("to")}>
          {(p) => (
            <Select {...p} value={to} onChange={(e) => setTo(e.target.value)} placeholder="Select status"
              options={allowed.map((s) => ({ value: s, label: humanize(s) }))} data-testid="status-to-select" />
          )}
        </FormField>
        <FormField label="Reason" required error={err("reason")} className="lc-wide"
          hint={to === "ON_HOLD" || to === "CANCELLED" ? "Required when holding or cancelling a project." : "At least 3 characters."}>
          {(p) => <textarea {...p} rows={2} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="status-reason-input" />}
        </FormField>
      </div>
      <ActionError error={a.error} fieldErrors={a.fieldErrors} testId="status-error" />
      <div className="lc-actions">
        <button className={`btn ${to === "CANCELLED" ? "btn-danger" : "btn-primary"}`} disabled={a.busy} data-testid="status-submit-btn">{a.busy ? "Saving..." : "Update status"}</button>
      </div>
      <ConfirmDialog open={confirm} danger busy={a.busy} title="Cancel this project?" confirmLabel="Cancel project"
        message="Cancelling is terminal: no further changes can be made to this project." onConfirm={send} onCancel={() => setConfirm(false)} testId="status-cancel-confirm" />
    </form>
  );
}

export default function LifecyclePanel({ project, onChanged }) {
  const api = useApi();
  const can = useCan();
  const toast = useToast();
  if (!project || project.record_status !== "ACTIVE") return null;
  const status = project.project_status;
  const showFeas = can("project.feasibility_review") && status === "RECOMMENDED";
  const showSanction = can("project.sanction") && status === "UNDER_FEASIBILITY_REVIEW";
  const showStatus = can("project.update_status") && (project.allowed_transitions || []).length > 0;
  if (!showFeas && !showSanction && !showStatus) return null;
  const common = { project, onChanged, api, toast };
  return (
    <Card title="Lifecycle actions" subtitle="Decisions here change the project status and are recorded in the audit trail." testId="lifecycle-panel">
      <div className="lc-card">
        <div className="lc-current">Current status: <Badge tone={statusTone(status)}>{humanize(status)}</Badge></div>
        {showFeas && <FeasibilityBlock {...common} />}
        {showSanction && <SanctionBlock {...common} />}
        {showStatus && <StatusBlock {...common} />}
      </div>
    </Card>
  );
}
