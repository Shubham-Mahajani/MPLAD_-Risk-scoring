import { useState } from "react";
import { errorMessage, useApi } from "../../shared/api";
import { Badge, Card, ConfirmDialog, ErrorNote, FormField, Select, useToast } from "../../shared/ui";
import { useCan } from "../../app/MeContext";
import { useLang } from "../../app/lang";
import { labelProjectStatus } from "../../shared/constants";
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
  const { lang, t } = useLang();
  if (!error) return null;
  const allowed = (error.details || []).flatMap((d) => d.allowed || []);
  // Field-level problems are shown inline; show the banner only when there is nothing field-specific.
  if (error.code === "VALIDATION_ERROR" && Object.keys(fieldErrors).length) return null;
  return (
    <div>
      <ErrorNote error={error} testId={testId} />
      {error.code === "INVALID_STATE_TRANSITION" && allowed.length > 0 && (
        <div className="lc-allowed" data-testid={`${testId}-allowed`}>
          <span className="lc-note">{t("lcAllowedNext")}</span>
          {allowed.map((s) => <Badge key={s} tone="info">{labelProjectStatus(s, lang)}</Badge>)}
        </div>
      )}
    </div>
  );
}

function FeasibilityBlock({ project, onChanged, api, toast }) {
  const { t } = useLang();
  const [decision, setDecision] = useState("");
  const [notes, setNotes] = useState("");
  const [local, setLocal] = useState({});
  const a = useAction(api, project, onChanged, toast);
  const submit = async (e) => {
    e.preventDefault();
    const le = {};
    if (!decision) le.decision = t("lcErrChooseDecision");
    if (notes.trim().length < 3) le.notes = t("lcErrNotes3");
    setLocal(le);
    if (Object.keys(le).length) return;
    const ok = await a.run("post", "feasibility", { decision, feasibility_notes: notes.trim() },
      { feasibility_notes: "notes" }, decision === "FEASIBLE" ? t("lcFeasOk") : t("lcFeasNo"));
    if (ok) { setDecision(""); setNotes(""); }
  };
  const err = (k) => local[k] || a.fieldErrors[k];
  return (
    <form className="lc-block" onSubmit={submit} noValidate data-testid="lifecycle-feasibility-form">
      <h3 className="lc-block-title">{t("lcFeasTitle")}</h3>
      <p className="lc-block-sub">{t("lcFeasSub")}</p>
      <FormField label={t("lcDecision")} required error={err("decision")}>
        {(p) => <Radios {...p} name="feas-decision" value={decision} onChange={setDecision} testId="feasibility-decision" aria-label={t("lcFeasAria")}
          options={[{ value: "FEASIBLE", label: t("lcFeasible") }, { value: "NOT_FEASIBLE", label: t("lcNotFeasible") }]} />}
      </FormField>
      <FormField label={t("lcNotes")} required error={err("notes")} hint={t("lcNotesHint")}>
        {(p) => <textarea {...p} rows={3} maxLength={5000} value={notes} onChange={(e) => setNotes(e.target.value)} data-testid="feasibility-notes-input" />}
      </FormField>
      <ActionError error={a.error} fieldErrors={a.fieldErrors} testId="feasibility-error" />
      <div className="lc-actions">
        <button className="btn btn-primary" disabled={a.busy} data-testid="feasibility-submit-btn">{a.busy ? t("lcSavingDots") : t("lcSubmitReview")}</button>
      </div>
    </form>
  );
}

function SanctionBlock({ project, onChanged, api, toast }) {
  const { t } = useLang();
  const [decision, setDecision] = useState("");
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [local, setLocal] = useState({});
  const [confirm, setConfirm] = useState(false);
  const a = useAction(api, project, onChanged, toast);

  const validate = () => {
    const le = {};
    if (!decision) le.decision = t("lcErrChooseDecision");
    if (decision === "SANCTION") {
      const raw = String(amount).trim();
      const n = Number(raw);
      if (raw === "" || !Number.isFinite(n) || n <= 0) le.amount = t("lcErrAmountGtZero");
      else if (n > MAX_AMOUNT) le.amount = t("lcErrAmountTooLarge");
      else if (!/^\d+(\.\d{1,2})?$/.test(raw)) le.amount = t("lcErrAmountDigits");
    }
    if (notes.trim().length < 3) le.notes = t("lcErrNotes3");
    setLocal(le);
    return Object.keys(le).length === 0;
  };
  const send = async () => {
    const body = { decision, sanction_notes: notes.trim() };
    if (decision === "SANCTION") body.sanctioned_amount = String(amount).trim();
    const ok = await a.run("post", "sanction", body, { sanction_notes: "notes", sanctioned_amount: "amount" },
      decision === "SANCTION" ? t("lcSancOk") : t("lcSancRejectOk"));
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
      <h3 className="lc-block-title">{t("lcSancTitle")}</h3>
      <p className="lc-block-sub">{t("lcSancSub")}</p>
      <FormField label={t("lcDecision")} required error={err("decision")}>
        {(p) => <Radios {...p} name="sanc-decision" value={decision} onChange={setDecision} testId="sanction-decision" aria-label={t("lcSancAria")}
          options={[{ value: "SANCTION", label: t("lcSanctionOpt") }, { value: "REJECT", label: t("lcRejectOpt") }]} />}
      </FormField>
      {decision === "SANCTION" && (
        <FormField label={t("lcSancAmount")} required error={err("amount")} hint={t("lcSancAmountHint")}>
          {(p) => (
            <span className="lc-money"><span aria-hidden="true">₹</span>
              <input {...p} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="sanction-amount-input" />
            </span>
          )}
        </FormField>
      )}
      <FormField label={t("lcNotes")} required error={err("notes")} hint={t("lcNotesHint")}>
        {(p) => <textarea {...p} rows={3} maxLength={5000} value={notes} onChange={(e) => setNotes(e.target.value)} data-testid="sanction-notes-input" />}
      </FormField>
      <ActionError error={a.error} fieldErrors={a.fieldErrors} testId="sanction-error" />
      <div className="lc-actions">
        <button className={`btn ${decision === "REJECT" ? "btn-danger" : "btn-primary"}`} disabled={a.busy} data-testid="sanction-submit-btn">
          {a.busy ? t("lcSavingDots") : decision === "REJECT" ? t("lcRejectProjectBtn") : t("lcRecordDecisionBtn")}
        </button>
      </div>
      <ConfirmDialog open={confirm} danger busy={a.busy} title={t("lcRejectDialogTitle")} confirmLabel={t("lcRejectProjectBtn")}
        message={t("lcRejectDialogMsg")} onConfirm={send} onCancel={() => setConfirm(false)} testId="sanction-reject-confirm" />
    </form>
  );
}

function StatusBlock({ project, onChanged, api, toast }) {
  const { lang, t } = useLang();
  const allowed = project.allowed_transitions || [];
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [local, setLocal] = useState({});
  const [confirm, setConfirm] = useState(false);
  const a = useAction(api, project, onChanged, toast);
  const send = async () => {
    const ok = await a.run("patch", "status", { to_status: to, reason: reason.trim() }, { reason: "reason", to_status: "to" },
      t("lcStatusChangedMsg", { status: labelProjectStatus(to, lang) }));
    setConfirm(false);
    if (ok) { setTo(""); setReason(""); }
  };
  const submit = (e) => {
    e.preventDefault();
    const le = {};
    if (!to) le.to = t("lcErrNextStatus");
    if (reason.trim().length < 3) le.reason = t("lcErrReason3");
    setLocal(le);
    if (Object.keys(le).length) return;
    if (to === "CANCELLED") setConfirm(true); else send();
  };
  const err = (k) => local[k] || a.fieldErrors[k];
  return (
    <form className="lc-block" onSubmit={submit} noValidate data-testid="lifecycle-status-form">
      <h3 className="lc-block-title">{t("lcChangeStatusTitle")}</h3>
      <p className="lc-block-sub">{t("lcChangeStatusSub")}</p>
      <div className="lc-grid">
        <FormField label={t("lcNextStatus")} required error={err("to")}>
          {(p) => (
            <Select {...p} value={to} onChange={(e) => setTo(e.target.value)} placeholder={t("lcSelectStatus")}
              options={allowed.map((s) => ({ value: s, label: labelProjectStatus(s, lang) }))} data-testid="status-to-select" />
          )}
        </FormField>
        <FormField label={t("lcReason")} required error={err("reason")} className="lc-wide"
          hint={to === "ON_HOLD" || to === "CANCELLED" ? t("lcReasonHintHold") : t("lcNotesHint")}>
          {(p) => <textarea {...p} rows={2} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="status-reason-input" />}
        </FormField>
      </div>
      <ActionError error={a.error} fieldErrors={a.fieldErrors} testId="status-error" />
      <div className="lc-actions">
        <button className={`btn ${to === "CANCELLED" ? "btn-danger" : "btn-primary"}`} disabled={a.busy} data-testid="status-submit-btn">{a.busy ? t("lcSavingDots") : t("lcUpdateStatusBtn")}</button>
      </div>
      <ConfirmDialog open={confirm} danger busy={a.busy} title={t("lcCancelDialogTitle")} confirmLabel={t("lcCancelDialogConfirm")}
        message={t("lcCancelDialogMsg")} onConfirm={send} onCancel={() => setConfirm(false)} testId="status-cancel-confirm" />
    </form>
  );
}

export default function LifecyclePanel({ project, onChanged }) {
  const api = useApi();
  const can = useCan();
  const { lang, t } = useLang();
  const toast = useToast();
  if (!project || project.record_status !== "ACTIVE") return null;
  const status = project.project_status;
  const showFeas = can("project.feasibility_review") && status === "RECOMMENDED";
  const showSanction = can("project.sanction") && status === "UNDER_FEASIBILITY_REVIEW";
  const showStatus = can("project.update_status") && (project.allowed_transitions || []).length > 0;
  if (!showFeas && !showSanction && !showStatus) return null;
  const common = { project, onChanged, api, toast };
  return (
    <Card title={t("lcTitle")} subtitle={t("lcSubtitle")} testId="lifecycle-panel">
      <div className="lc-card">
        <div className="lc-current">{t("lcCurrentStatus")} <Badge tone={statusTone(status)}>{labelProjectStatus(status, lang)}</Badge></div>
        {showFeas && <FeasibilityBlock {...common} />}
        {showSanction && <SanctionBlock {...common} />}
        {showStatus && <StatusBlock {...common} />}
      </div>
    </Card>
  );
}
