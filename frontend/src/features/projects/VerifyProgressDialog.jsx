import { useState } from "react";
import { errorMessage, useApi } from "../../shared/api";
import { invalidate } from "../../shared/hooks";
import { Callout, FormErrorSummary, FormField, Modal, useToast, formatDate } from "../../shared/ui";
import { useTx } from "../../shared/tx";
import { EvidenceLink } from "./ProgressUpdatesList";

const MODES = ["asReported", "corrected", "reject"];
const NOTE_MAX = 1000;

/** Verify / reject one reported progress update (District Authority). Mirrors the server rules client-side. */
export default function VerifyProgressDialog({ open, project, update, onClose, onDone }) {
  const tx = useTx();
  const api = useApi();
  const toast = useToast();
  const reported = Number(update.reported_physical_progress);
  const [mode, setMode] = useState("asReported");
  const [value, setValue] = useState(String(reported));
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [local, setLocal] = useState({});
  const [server, setServer] = useState({});
  const [fail, setFail] = useState(null);
  const [busy, setBusy] = useState(false);
  const err = (k) => local[k] || server[k];

  const labels = {
    asReported: tx("verify.dialog.asReported", "Verify as reported"),
    corrected: tx("verify.dialog.corrected", "Verify with a corrected figure"),
    reject: tx("verify.dialog.reject", "Reject"),
  };

  const validate = () => {
    const e = {};
    const trimmed = note.trim();
    if (mode === "corrected") {
      const n = Number(String(value).trim());
      if (String(value).trim() === "" || !Number.isFinite(n) || n < 0 || n > 100) e.value = tx("verify.err.range", "Enter a value between 0 and 100.");
      else if (!/^\d+(\.\d{1,2})?$/.test(String(value).trim())) e.value = tx("verify.err.decimals", "Use at most two decimal places.");
      else if (Math.abs(n - reported) < 0.005) e.value = tx("verify.err.same", "The corrected figure is the same as the reported one. Choose 'Verify as reported' instead.");
      if (!trimmed) e.note = tx("verify.err.noteCorrected", "Explain why the verified figure differs from the reported one.");
    }
    if (mode === "reject" && !trimmed) e.note = tx("verify.err.noteReject", "Enter the reason for rejection.");
    if (note.length > NOTE_MAX) e.note = tx("verify.err.noteLen", "Keep the note within {n} characters.", { n: NOTE_MAX });
    return e;
  };

  const submit = async () => {
    const e = validate();
    setLocal(e); setServer({}); setFail(null);
    if (Object.keys(e).length) { setConfirming(false); return; }
    if (mode === "reject" && !confirming) { setConfirming(true); return; }
    const body = { decision: mode === "reject" ? "REJECT" : "VERIFY" };
    if (mode === "corrected") body.verified_physical_progress = String(value).trim();
    if (note.trim()) body.note = note.trim();
    setBusy(true);
    try {
      await api.post(`/projects/${project.id}/progress-updates/${update.id}/verify`, body);
      toast.success(mode === "reject" ? tx("verify.toast.rejected", "Progress report rejected. The agency can submit a new update.") : tx("verify.toast.verified", "Progress verified. The risk analysis will use the verified figure."));
      ["/projects", "/progress-updates", "/dashboard", "/risk-queue", "/audit-events"].forEach((p) => invalidate(p));
      onDone?.();
      onClose();
    } catch (ex) {
      const m = errorMessage(ex);
      setConfirming(false);
      const fe = {};
      (m.details || []).forEach((d) => {
        const raw = Array.isArray(d.loc) ? d.loc[d.loc.length - 1] : String(d.field || "").split(".").pop();
        if (raw === "note") fe.note = d.message || d.msg;
        else if (raw === "verified_physical_progress") fe.value = d.message || d.msg;
      });
      setServer(fe);
      if (!(m.code === "VALIDATION_ERROR" && Object.keys(fe).length)) {
        let text = m.message;
        if (m.code === "FORBIDDEN") text = m.message || tx("verify.err.forbidden", "You are not allowed to decide this report.");
        else if (m.code === "NOT_FOUND") text = tx("verify.err.notFound", "This progress update is no longer available to you.");
        else if (m.code === "INVALID_STATE_TRANSITION" || m.code === "CONFLICT") {
          text = m.message || tx("verify.err.conflict", "This report has already been decided.");
          invalidate("/progress-updates"); invalidate("/projects");
        }
        setFail({ code: m.code, text, extra: (m.details || []).map((d) => d.message || d.msg).filter(Boolean).join(" ") });
      }
    } finally { setBusy(false); }
  };

  const summary = [
    ...(err("value") ? [{ id: "pv-value", message: err("value") }] : []),
    ...(err("note") ? [{ id: "pv-note", message: err("note") }] : []),
  ];
  const decided = fail && ["INVALID_STATE_TRANSITION", "CONFLICT", "NOT_FOUND"].includes(fail.code);
  const rejectMode = mode === "reject";

  return (
    <Modal open={open} onClose={busy ? undefined : onClose} title={tx("verify.dialog.title", "Verify progress report")} size="md" testId="verify-progress-dialog"
      footer={(
        <div className="pv-foot-equal">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={confirming ? () => setConfirming(false) : onClose} data-testid="verify-cancel">
            {confirming ? tx("verify.dialog.back", "Go back") : decided ? tx("verify.dialog.close", "Close") : tx("verify.dialog.cancel", "Cancel")}
          </button>
          {!decided && (
            <button type="button" className={`btn ${rejectMode ? "btn-danger" : "btn-primary"}`} disabled={busy} aria-busy={busy || undefined} onClick={submit} data-testid="verify-submit">
              {busy ? tx("verify.dialog.saving", "Saving…") : rejectMode ? (confirming ? tx("verify.dialog.confirmReject", "Confirm rejection") : tx("verify.dialog.reject", "Reject")) : tx("verify.dialog.submitVerify", "Verify progress")}
            </button>
          )}
        </div>
      )}>
      <div className="pv-dialog">
        <p className="pv-what">{tx("verify.dialog.what", "Verification is a human review of the progress an agency reported. Verified figures feed the risk analysis as the latest verified progress. Your decision is final for this report; a new report replaces it.")}</p>
        <dl className="pv-report" data-testid="verify-report-details">
          <div><dt>{tx("verify.reported", "Reported")}</dt><dd className="num">{reported}%</dd></div>
          <div><dt>{tx("verify.date", "Progress date")}</dt><dd>{formatDate(update.progress_date)}</dd></div>
          <div><dt>{tx("verify.milestone", "Milestone")}</dt><dd>{update.milestone || "—"}</dd></div>
          <div><dt>{tx("verify.agency", "Reported by")}</dt><dd>{update.reported_by?.display_name || update.reporter_agency || project.implementing_agency?.name || "—"}</dd></div>
          <div><dt>{tx("verify.evidence", "Evidence")}</dt><dd><EvidenceLink r={update} tx={tx} /></dd></div>
        </dl>

        <FormErrorSummary errors={summary} title={tx("verify.errorSummary", "Please fix the following")} />
        {fail && <Callout tone="error" testId="verify-error">{fail.text}{fail.extra ? ` ${fail.extra}` : ""}</Callout>}

        <fieldset className="pv-radios" disabled={busy || decided}>
          <legend>{tx("verify.dialog.decision", "Your decision")}</legend>
          {MODES.map((m) => (
            <label key={m} className="pv-radio">
              <input type="radio" name="pv-mode" value={m} checked={mode === m} data-testid={`verify-mode-${m}`}
                onChange={() => { setMode(m); setConfirming(false); setLocal({}); setServer({}); if (m !== "corrected") setValue(String(reported)); }} />
              <span>{labels[m]}</span>
            </label>
          ))}
        </fieldset>

        {mode === "corrected" && (
          <FormField htmlFor="pv-value" label={tx("verify.dialog.value", "Verified progress (%)")} required error={err("value")}>
            {(p) => (
              <div className="pv-slider">
                <input type="range" min="0" max="100" step="1" aria-label={tx("verify.dialog.slider", "Verified progress slider")} value={Number(value) || 0} onChange={(e) => setValue(e.target.value)} disabled={busy} data-testid="verify-slider" />
                <input {...p} id="pv-value" type="number" min="0" max="100" step="0.01" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} disabled={busy} data-testid="verify-value-input" />
              </div>
            )}
          </FormField>
        )}

        <FormField htmlFor="pv-note" label={tx("verify.dialog.note", "Note")} required={mode !== "asReported"} error={err("note")}
          hint={mode === "asReported" ? tx("verify.dialog.noteOptional", "Optional.") : rejectMode ? tx("verify.dialog.noteRejectHint", "Required. The agency will see this reason.") : tx("verify.dialog.noteCorrectedHint", "Required when the figure differs from the reported one.")}>
          {(p) => <textarea {...p} id="pv-note" rows={2} maxLength={NOTE_MAX + 100} value={note} onChange={(e) => setNote(e.target.value)} disabled={busy || decided} data-testid="verify-note" />}
        </FormField>

        {confirming && (
          <p className="pv-confirm" role="alert" data-testid="verify-reject-confirm">{tx("verify.dialog.confirmText", "Reject this report? The agency will be asked to submit a new update. This decision cannot be changed.")}</p>
        )}
      </div>
    </Modal>
  );
}
