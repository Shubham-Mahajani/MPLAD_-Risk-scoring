import { useEffect, useState } from "react";
import { PageHeader } from "../../shared/ui";
import { useApi } from "../../shared/api";
import EvidencePanel from "./EvidencePanel";
import "./evidence.css";

export default function EvidencePage() {
  const api = useApi();
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState("");
  useEffect(() => { api.get("/projects", { params: { page_size: 100 } }).then((r) => setProjects(r.data.data)).catch(() => setProjects([])); }, [api]);
  return (
    <div className="page" data-testid="evidence-page">
      <PageHeader kicker="Integrity" title="Evidence" />
      <div className="filters">
        <label className="field grow"><span>Project</span>
          <select value={projectId} onChange={(e) => setProjectId(e.target.value)} data-testid="evidence-project-select">
            <option value="">All permitted projects</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.source_project_id} — {p.title}</option>)}
          </select>
        </label>
      </div>
      {!projectId && <p className="small muted" data-testid="evidence-select-hint">Select a project to upload new evidence.</p>}
      <EvidencePanel key={projectId || "all"} projectId={projectId || undefined} />
    </div>
  );
}
