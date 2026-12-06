import { useState } from "react";
import { Sparkles } from "lucide-react";
import { errorMessage, useApi } from "../../shared/api";
import { ErrorNote, formatDateTime } from "../../shared/ui";
import { useCan } from "../../app/MeContext";
import { detectorLabel } from "../risk/RiskPanel";
import "./investigations.css";

function List({ title, items, testId, mono }) {
  if (!items?.length) return null;
  return (
    <>
      <h3>{title}</h3>
      <ul data-testid={testId}>{items.map((x, i) => <li key={i} className={mono ? "mono small" : ""}>{x}</li>)}</ul>
    </>
  );
}

export default function AiBriefPanel({ investigationId, brief, onGenerated }) {
  const api = useApi();
  const can = useCan();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const generate = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post(`/investigations/${investigationId}/ai-brief`);
      onGenerated?.(r.data.data);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel ai-panel" data-testid="ai-brief-panel">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        <span className="ai-label" data-testid="ai-brief-label"><Sparkles size={12} /> {brief?.label || "AI draft — not a finding"}</span>
        {can("ai.brief") && (
          <button className="btn btn-ghost" onClick={generate} disabled={busy} data-testid="ai-brief-generate-btn">
            {busy ? "Drafting…" : brief ? "Regenerate draft" : "Generate draft"}
          </button>
        )}
      </div>
      <p className="small muted" style={{ marginTop: 10 }}>
        The assistant only summarises the records supplied to it. It cannot change scores, statuses or outcomes, and its text is not evidence.
      </p>
      <ErrorNote error={error} testId="ai-brief-error" />
      {!brief ? <p className="muted small" data-testid="ai-brief-empty">No draft generated yet.</p> : (
        <div data-testid="ai-brief-content">
          <h3>Summary</h3>
          <p data-testid="ai-brief-summary">{brief.summary || <span className="muted">No summary returned.</span>}</p>
          <List title="Detector explanations" testId="ai-brief-detectors"
            items={brief.detector_explanations?.map((d) => `${detectorLabel(d.detector_type)}: ${d.explanation}`)} />
          <List title="Cited record IDs" testId="ai-brief-evidence-ids" items={brief.evidence_ids} mono />
          <List title="Information gaps" testId="ai-brief-gaps" items={brief.gaps} />
          <List title="Neutral verification questions" testId="ai-brief-questions" items={brief.verification_questions} />
          {brief.removed_citations?.length > 0 && (
            <p className="small muted" data-testid="ai-brief-removed">{brief.removed_citations.length} uncited/unknown ID(s) were removed because they were not in the supplied records.</p>
          )}
          <p className="mono small muted hash">{brief.model} · {formatDateTime(brief.generated_at)} · input SHA-256 {brief.input_hash}</p>
        </div>
      )}
    </section>
  );
}
