import { useState } from "react";
import { NoAccess, PageHeader, Select } from "../../shared/ui";
import { useFetch } from "../../shared/hooks";
import { useLang } from "../../app/lang";
import { useCan } from "../../app/MeContext";
import EvidencePanel from "./EvidencePanel";
import "./evidence.css";

export default function EvidencePage() {
  const { t } = useLang();
  const can = useCan();
  const [projectId, setProjectId] = useState("");
  const projects = useFetch("/projects", { page_size: 100 }).data || []; // shared SWR cache (no raw effect fetch)
  if (!can("evidence.view")) return <div className="page" data-testid="evidence-page"><NoAccess testId="evidence-not-permitted" /></div>;
  return (
    <div className="page" data-testid="evidence-page">
      <PageHeader kicker={t("evKicker")} title={t("evidence")} />
      <div className="filters">
        <label className="field grow"><span>{t("rqColProject")}</span>
          <Select value={projectId} onChange={(e) => setProjectId(e.target.value)} data-testid="evidence-project-select">
            <option value="">{t("evAllPermittedProjects")}</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.source_project_id} — {p.title}</option>)}
          </Select>
        </label>
      </div>
      {!projectId && <p className="small muted" data-testid="evidence-select-hint">{t("evSelectHint")}</p>}
      <EvidencePanel key={projectId || "all"} projectId={projectId || undefined} />
    </div>
  );
}
