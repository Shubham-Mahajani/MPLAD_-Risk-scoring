import { useState } from "react";
import { errorMessage, useApi } from "../../shared/api";
import { Card, ErrorNote, FormField, Select, formatDate, useToast } from "../../shared/ui";
import { useCan } from "../../app/MeContext";
import "./lifecycle.css";

const TERMINAL = ["COMPLETED", "CANCELLED", "REJECTED"];
const FIELD_MAP = { reported_physical_progress: "progress", progress_date: "date", milestone: "milestone", evidence_id: "evidence" };

export default function ProgressForm({ project, onChanged }) {
  const api = useApi();
  const can = useCan();
  const toast = useToast();
  const [progress, setProgress] = useState("0");
  const [date, setDate] = useState("");
  const [milestone, setMilestone] = useState("");
  const [evidence, setEvidence] = useState("");
  const [local, setLocal] = useState({});
  const [server, setServer] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  if (!project || project.record_status !== "ACTIVE" || !can("project.update_progress")) return null;
  const closed = TERMINAL.includes(project.project_status);
  const docs = (project.documents || []).filter((d) => d.record_status === "ACTIVE" || !d.record_status);
  const last = (project.progress_updates || []).filter((u) => u.record_status === "ACTIVE" || !u.record_status).slice(-1)[0];
  const err = (k) => local[k] || server[k];

  const submit = async (e) => {
    e.preventDefault();
    const le = {};
    const raw = String(progress).trim();
    const n = Number(raw);
    if (raw === "" || !Number.isFinite(n) || n < 0 || n > 100) le.progress = "Enter a value between 0 and 100.";
    else if (!/^\d+(\.\d{1,2})?$/.test(raw)) le.progress = "Use at most two decimal places.";
    if (!date) le.date = "Choose the date of this report.";
    if (milestone.length > 300) le.milestone = "Keep the milestone under 300 characters.";
    setLocal(le); setServer({}); setError(null);
    if (Object.keys(le).length) return;
    const body = { reported_physical_progress: raw, progress_date: date };
    if (milestone.trim()) body.milestone = milestone.trim();
    if (evidence) body.evidence_id = evidence;
    setBusy(true);
    try {
      await api.post(`/projects/${project.id}/progress-updates`, body);
      toast.success("Progress update saved as unverified.");
      setProgress("0"); setDate(""); setMilestone(""); setEvidence("");
      if (onChanged) onChanged();
    } catch (ex) {
      const m = errorMessage(ex);
      const fe = {};
      (m.details || []).forEach((d) => {
        const raw2 = Array.isArray(d.loc) ? d.loc[d.loc.length - 1] : String(d.field || "").split(".").pop();
        const key = FIELD_MAP[raw2];
        if (key) fe[key] = d.message || d.msg || m.message;
      });
      setServer(fe);
      setError(m.code === "VALIDATION_ERROR" && Object.keys(fe).length ? null : m);
    } finally { setBusy(false); }
  };

  return (
    <Card title="Report physical progress" subtitle="Updates are saved as UNVERIFIED until the District Authority or an investigator verifies them." testId="progress-form-card">
      {closed ? (
        <p className="notice warn" data-testid="progress-closed">Progress can no longer be reported for a project with this status.</p>
      ) : (
        <form className="lc-block" onSubmit={submit} noValidate data-testid="progress-form">
          {last && <p className="lc-note" data-testid="progress-last">Last reported: {Number(last.reported_physical_progress)}% on {formatDate(last.progress_date)}.</p>}
          <FormField label="Reported physical progress (%)" required error={err("progress")}>
            {(p) => (
              <div className="lc-slider-row">
                <input type="range" min="0" max="100" step="1" aria-label="Progress slider" value={Number(progress) || 0} onChange={(e) => setProgress(e.target.value)} data-testid="progress-slider" />
                <input {...p} type="number" min="0" max="100" step="0.01" inputMode="decimal" value={progress} onChange={(e) => setProgress(e.target.value)} data-testid="progress-value-input" />
              </div>
            )}
          </FormField>
          <div className="lc-grid">
            <FormField label="Progress date" required error={err("date")}>
              {(p) => <input {...p} type="date" value={date} onChange={(e) => setDate(e.target.value)} data-testid="progress-date-input" />}
            </FormField>
            <FormField label="Milestone" error={err("milestone")} hint="Optional, e.g. Foundation complete.">
              {(p) => <input {...p} maxLength={300} value={milestone} onChange={(e) => setMilestone(e.target.value)} data-testid="progress-milestone-input" />}
            </FormField>
            {docs.length > 0 && (
              <FormField label="Supporting document" error={err("evidence")} hint="Optional. Link an uploaded document as evidence." className="lc-wide">
                {(p) => <Select {...p} value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="None"
                  options={docs.map((d) => ({ value: d.id, label: d.original_filename || d.id }))} data-testid="progress-evidence-select" />}
              </FormField>
            )}
          </div>
          <p className="lc-note">Reported progress is self-reported and requires verification before it is relied on.</p>
          <ErrorNote error={error} testId="progress-error" />
          <div className="lc-actions">
            <button className="btn btn-primary" disabled={busy} data-testid="progress-submit-btn">{busy ? "Saving..." : "Submit progress update"}</button>
          </div>
        </form>
      )}
    </Card>
  );
}
