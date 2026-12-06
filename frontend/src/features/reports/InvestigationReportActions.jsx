import { useState } from "react";
import { FileJson, FileText } from "lucide-react";
import { errorMessage, useApi } from "../../shared/api";
import { ErrorNote } from "../../shared/ui";
import { saveBlob } from "../evidence/EvidencePanel";

export default function InvestigationReportActions({ investigationId }) {
  const api = useApi();
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);

  const exportJson = async () => {
    const r = await api.get(`/reports/investigations/${investigationId}`);
    const blob = new Blob([JSON.stringify(r.data.data, null, 2)], { type: "application/json" });
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href;
    a.download = `investigation-${investigationId}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  };
  const exportPdf = () => saveBlob(api, `/reports/investigations/${investigationId}`, `investigation-${investigationId}.pdf`, { format: "pdf" });
  const run = (kind, fn) => async () => {
    setBusy(kind);
    setError(null);
    try { await fn(); } catch (err) { setError(errorMessage(err)); } finally { setBusy(null); }
  };

  return (
    <span className="btn-row" data-testid="investigation-report-actions">
      <button type="button" className="btn btn-ghost" onClick={run("json", exportJson)} disabled={!!busy} data-testid="report-json-btn"><FileJson size={14} /> {busy === "json" ? "Exporting…" : "Report JSON"}</button>
      <button type="button" className="btn btn-ghost" onClick={run("pdf", exportPdf)} disabled={!!busy} data-testid="report-pdf-btn"><FileText size={14} /> {busy === "pdf" ? "Exporting…" : "Report PDF"}</button>
      <ErrorNote error={error} testId="report-export-error" />
    </span>
  );
}
