import { useState } from "react";
import { FileDown } from "lucide-react";
import { errorMessage, useApi } from "../../shared/api";
import { ErrorNote } from "../../shared/ui";
import { saveBlob } from "../evidence/EvidencePanel";

export default function ExportQueueButton({ riskBand, districtId }) {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    const params = {};
    if (riskBand) params.risk_band = riskBand;
    if (districtId) params.district_id = districtId;
    try { await saveBlob(api, "/reports/risk-queue.csv", "risk-queue.csv", params); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };
  return (
    <span data-testid="export-queue">
      <button type="button" className="btn btn-ghost" onClick={run} disabled={busy} data-testid="export-queue-csv-btn">
        <FileDown size={14} /> {busy ? "Exporting…" : "Export CSV"}
      </button>
      <ErrorNote error={error} testId="export-queue-error" />
    </span>
  );
}
