import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { errorMessage, useApi } from "../../shared/api";
import { Empty, ErrorNote, PageHeader, Spinner, Tag, formatDateTime, humanize } from "../../shared/ui";
import { useCan } from "../../app/MeContext";
import RiskPanel from "../risk/RiskPanel";
import EvidencePanel from "../evidence/EvidencePanel";
import InvestigationReportActions from "../reports/InvestigationReportActions";
import AiBriefPanel from "./AiBriefPanel";
import { AssignReviewer, NotesTimeline, OutcomePanel, StatusActions, StatusHistory } from "./CasePanels";
import { invStatusTone } from "./labels";
import "./investigations.css";

function CaseFacts({ inv }) {
  const p = inv.project;
  return (
    <dl className="facts facts-wide" data-testid="investigation-facts">
      <div className="fact"><dt>Project</dt><dd><Link to={`/projects/${p.id}`} data-testid="investigation-project-link">{p.title}</Link><div className="mono small muted">{p.source_project_id}</div></dd></div>
      <div className="fact"><dt>District</dt><dd>{p.district_name}</dd></div>
      <div className="fact"><dt>Project status (unchanged by case)</dt><dd>{humanize(p.project_status)}</dd></div>
      <div className="fact"><dt>Opened</dt><dd>{formatDateTime(inv.opened_at)}</dd></div>
      <div className="fact"><dt>Reason for review</dt><dd data-testid="investigation-reason">{inv.reason_for_review}</dd></div>
    </dl>
  );
}

export default function InvestigationDetailPage() {
  const { investigationId } = useParams();
  const api = useApi();
  const can = useCan();
  const [inv, setInv] = useState(null);
  const [error, setError] = useState(null);

  const allowed = can("investigation.view");
  const load = useCallback(() => {
    if (!allowed) return;
    api.get(`/investigations/${investigationId}`).then((r) => { setInv(r.data.data); setError(null); }).catch((e) => setError(errorMessage(e)));
  }, [api, investigationId, allowed]);
  useEffect(load, [load]);

  const back = <Link to="/investigations" className="back-link" data-testid="back-to-investigations"><ArrowLeft size={14} /> All investigations</Link>;
  if (!allowed) return <div className="page">{back}<Empty title="Not permitted" testId="investigation-not-permitted">Your role does not have access to investigations.</Empty></div>;
  if (error) return <div className="page">{back}<ErrorNote error={error} testId="investigation-detail-error" /></div>;
  if (!inv) return <div className="page"><Spinner /></div>;
  const manage = can("investigation.manage") && inv.investigation_status !== "CLOSED";
  return (
    <div className="page" data-testid="investigation-detail-page">
      {back}
      <PageHeader kicker={<span className="mono">{inv.id}</span>} title={inv.title}>
        <Tag tone={invStatusTone(inv.investigation_status)} testId="investigation-status-tag">{humanize(inv.investigation_status)}</Tag>
        {inv.is_synthetic && <Tag tone="warn">Synthetic</Tag>}
        {can("report.export") && <InvestigationReportActions investigationId={inv.id} />}
      </PageHeader>
      <CaseFacts inv={inv} />
      <div className="inv-grid">
        <div>
          <section className="section" data-testid="investigation-risk-section">
            <h2 className="section-title">Triggering risk assessment</h2>
            <RiskPanel a={inv.risk_assessment} />
          </section>
          <NotesTimeline inv={inv} evidence={inv.evidence} onDone={load} />
          <section className="section"><h2 className="section-title">Evidence</h2>
            <EvidencePanel projectId={inv.project_id} investigationId={inv.id} onChange={load} />
          </section>
          <StatusHistory rows={inv.status_history} />
        </div>
        <aside>
          {manage && <StatusActions inv={inv} onDone={load} />}
          {manage && <AssignReviewer inv={inv} onDone={load} />}
          <AiBriefPanel investigationId={inv.id} brief={inv.ai_brief_draft} onGenerated={(b) => setInv((x) => ({ ...x, ai_brief_draft: b }))} />
          <OutcomePanel inv={inv} onDone={load} />
        </aside>
      </div>
    </div>
  );
}
