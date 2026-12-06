import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FolderSearch, X } from "lucide-react";
import { errorMessage, useApi } from "../../shared/api";
import { ErrorNote } from "../../shared/ui";
import { useMe } from "../../app/MeContext";
import "./investigations.css";

function ProjectPicker({ value, onChange }) {
  const api = useApi();
  const [projects, setProjects] = useState([]);
  useEffect(() => { api.get("/projects", { params: { page_size: 100 } }).then((r) => setProjects(r.data.data)).catch(() => setProjects([])); }, [api]);
  return (
    <label className="field span-2"><span>Project</span>
      <select required value={value} onChange={(e) => onChange(e.target.value)} data-testid="create-investigation-project-select">
        <option value="">Select a permitted project</option>
        {projects.map((p) => <option key={p.id} value={p.id}>{p.source_project_id} — {p.title}</option>)}
      </select>
    </label>
  );
}

function CreateForm({ projectId, assessmentId, onClose, onCreated }) {
  const api = useApi();
  const navigate = useNavigate();
  const { me } = useMe();
  const [form, setForm] = useState({ project_id: projectId || "", title: "", reason_for_review: "", assign_self: true });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { project_id: form.project_id, title: form.title, reason_for_review: form.reason_for_review };
      if (assessmentId) body.risk_assessment_id = assessmentId;
      if (form.assign_self && me?.id) body.assigned_reviewer_id = me.id;
      const r = await api.post("/investigations", body);
      onCreated?.(r.data.data);
      onClose();
      navigate(`/investigations/${r.data.data.id}`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose} data-testid="create-investigation-modal">
      <form className="modal form-grid" onClick={(e) => e.stopPropagation()} onSubmit={submit} data-testid="create-investigation-form">
        <div className="span-2" style={{ display: "flex", justifyContent: "space-between" }}>
          <h2 className="panel-title">Open an investigation</h2>
          <button type="button" className="btn btn-ghost" onClick={onClose} data-testid="create-investigation-close-btn"><X size={14} /></button>
        </div>
        {projectId ? <p className="span-2 mono small muted">Project {projectId}{assessmentId ? ` · assessment ${assessmentId}` : ""}</p>
          : <ProjectPicker value={form.project_id} onChange={(v) => setForm((f) => ({ ...f, project_id: v }))} />}
        <label className="field span-2"><span>Case title</span>
          <input required minLength={3} maxLength={300} value={form.title} onChange={set("title")} data-testid="create-investigation-title-input" />
        </label>
        <label className="field span-2"><span>Reason for review</span>
          <textarea required minLength={3} rows={3} value={form.reason_for_review} onChange={set("reason_for_review")} data-testid="create-investigation-reason-input" />
        </label>
        <label className="span-2 small" style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input type="checkbox" checked={form.assign_self} onChange={set("assign_self")} data-testid="create-investigation-assign-self" /> Assign the case to me
        </label>
        <div className="span-2"><ErrorNote error={error} testId="create-investigation-error" /></div>
        <div className="span-2 actions">
          <button className="btn btn-primary" disabled={busy} data-testid="create-investigation-submit-btn">{busy ? "Opening…" : "Open case"}</button>
        </div>
      </form>
    </div>
  );
}

export default function CreateInvestigationButton({ projectId, assessmentId, onCreated }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn-primary" onClick={() => setOpen(true)} data-testid="create-investigation-btn">
        <FolderSearch size={14} /> Open investigation
      </button>
      {open && <CreateForm projectId={projectId} assessmentId={assessmentId} onClose={() => setOpen(false)} onCreated={onCreated} />}
    </>
  );
}
