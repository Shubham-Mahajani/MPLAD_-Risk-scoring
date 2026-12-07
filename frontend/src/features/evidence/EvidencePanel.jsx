import { useEffect, useMemo, useRef, useState } from "react";
import { Download, History, ShieldCheck, Upload } from "lucide-react";
import { errorMessage, useApi } from "../../shared/api";
import { invalidate, useFetch } from "../../shared/hooks";
import { ErrorNote, Spinner, Tag, formatDateTime } from "../../shared/ui";
import { useCan } from "../../app/MeContext";
import { useTx } from "../../shared/tx";
import { ACCEPT, VersionChip, saveBlob } from "./versionUtils";
import UploadVersionModal from "./UploadVersionModal";
import VersionHistoryDrawer from "./VersionHistoryDrawer";

export { saveBlob };

const VERIFY_TONE = { MATCH: "ok", MISMATCH: "crit", MISSING: "warn" };

function UploadForm({ projectId, investigationId, onDone }) {
  const api = useApi();
  const canAttach = useCan()("investigation.view");
  const [form, setForm] = useState({ document_type: "", source_description: "", document_date: "", attach: Boolean(investigationId) });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    const fd = new FormData();
    fd.append("file", file);
    fd.append("document_type", form.document_type);
    if (projectId) fd.append("project_id", projectId);
    if (investigationId && canAttach && form.attach) fd.append("investigation_id", investigationId);
    if (form.source_description) fd.append("source_description", form.source_description);
    if (form.document_date) fd.append("document_date", form.document_date);
    setBusy(true);
    try {
      await api.post("/evidence", fd);
      setFile(null);
      e.target.reset();
      setForm((f) => ({ ...f, document_type: "", source_description: "", document_date: "" }));
      setError(null);
      onDone();
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };
  return (
    <form className="ev-upload" onSubmit={submit} data-testid="evidence-upload-form">
      <label className="field"><span>File (PDF, image, XLSX, CSV, TXT)</span>
        <input type="file" required accept={ACCEPT} onChange={(e) => setFile(e.target.files[0] || null)} data-testid="evidence-file-input" /></label>
      <label className="field"><span>Document type</span>
        <input required minLength={2} maxLength={100} value={form.document_type} onChange={set("document_type")} placeholder="e.g. Measurement book" data-testid="evidence-type-input" /></label>
      <label className="field"><span>Document date</span><input type="date" value={form.document_date} onChange={set("document_date")} data-testid="evidence-date-input" /></label>
      <label className="field"><span>Source / description</span><input value={form.source_description} onChange={set("source_description")} data-testid="evidence-source-input" /></label>
      {investigationId && canAttach && <label className="small"><input type="checkbox" checked={form.attach} onChange={set("attach")} data-testid="evidence-attach-case-checkbox" /> Attach to this case (hidden from agencies)</label>}
      <button className="btn btn-primary" disabled={busy || !file} data-testid="evidence-upload-btn"><Upload size={14} /> {busy ? "Hashing & storing…" : "Upload"}</button>
      <div style={{ gridColumn: "1 / -1" }}><ErrorNote error={error} testId="evidence-upload-error" /></div>
    </form>
  );
}

function EvidenceRow({ e, onVerify, onDownload, onUploadVersion, onHistory, canVerify, canUpload, canHistory, busy }) {
  const tx = useTx();
  return (
    <tr data-testid={`evidence-row-${e.id}`}>
      <td><strong>{e.original_filename}</strong>
        <div className="ev-vline"><VersionChip version={e.version} current={e.is_current !== false} count={e.version_count} testId={`evidence-version-chip-${e.id}`} /></div>
        <div className="small muted">{e.document_type} · {formatDateTime(e.uploaded_at)}</div>
        {e.change_note && <div className="small muted ev-wrap" data-testid={`evidence-change-note-${e.id}`}>{tx("evidence.version.noteLabel", "Change note")}: {e.change_note}</div>}
        {e.investigation_id && <Tag tone="info">Case evidence</Tag>}</td>
      <td>{e.has_file ? <Tag tone="ok" testId={`evidence-stored-${e.id}`}>File stored</Tag> : <Tag tone="warn" testId={`evidence-reference-${e.id}`}>Reference only</Tag>}</td>
      <td className="ev-fp" title={e.sha256 || undefined} data-testid={`evidence-sha-${e.id}`}>{e.sha256 || <span className="muted">No fingerprint</span>}</td>
      <td>{e.last_verify_status ? <><Tag tone={VERIFY_TONE[e.last_verify_status]} testId={`evidence-verify-status-${e.id}`}>{e.last_verify_status}</Tag><div className="small muted">{formatDateTime(e.last_verified_at)}</div></> : <span className="small muted">Not checked</span>}</td>
      <td><div className="ev-actions">
        {e.has_file && <button className="btn btn-ghost" onClick={() => onDownload(e)} data-testid={`evidence-download-${e.id}`}><Download size={12} /> Download</button>}
        {canVerify && <button className="btn btn-ghost" disabled={busy === e.id} onClick={() => onVerify(e)} data-testid={`evidence-verify-${e.id}`}><ShieldCheck size={12} /> {busy === e.id ? "Checking…" : "Verify hash"}</button>}
        {canUpload && <button className="btn btn-ghost" onClick={(ev) => onUploadVersion(e, ev.currentTarget)} data-testid={`evidence-new-version-${e.id}`}><Upload size={12} /> {tx("evidence.version.upload", "Upload new version")}</button>}
        {canHistory && <button className="btn btn-ghost" onClick={(ev) => onHistory(e, ev.currentTarget)} data-testid={`evidence-history-${e.id}`}><History size={12} /> {tx("evidence.version.history", "Version history")}</button>}
      </div></td>
    </tr>
  );
}

export default function EvidencePanel({ projectId, investigationId, onChange }) {
  const api = useApi();
  const can = useCan();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [result, setResult] = useState(null);
  const [upDoc, setUpDoc] = useState(null);
  const [histDoc, setHistDoc] = useState(null);
  const triggerRef = useRef(null);
  const openUpload = (e, el) => { triggerRef.current = el; setUpDoc(e); };
  const openHistory = (e, el) => { triggerRef.current = el; setHistDoc(e); };

  // Through the shared SWR cache: deduped, no double request, and mutations refresh via invalidate("/evidence").
  const params = { page_size: 100 };
  if (projectId) params.project_id = projectId;
  else if (investigationId) params.investigation_id = investigationId;
  const res = useFetch("/evidence", params);
  const items = useMemo(
    () => (res.data ? res.data.filter((e) => !investigationId || !e.investigation_id || e.investigation_id === investigationId) : null),
    [res.data, investigationId]
  );
  useEffect(() => { if (res.error) setError(res.error); }, [res.error]);
  const load = () => invalidate("/evidence");

  const verify = async (e) => {
    setBusy(e.id);
    try { const r = await api.post(`/evidence/${e.id}/verify`); setResult({ id: e.id, name: e.original_filename, ...r.data.data }); load(); } catch (err) { setError(errorMessage(err)); } finally { setBusy(null); }
  };
  const download = (e) => saveBlob(api, `/evidence/${e.id}/download`, e.original_filename).catch((err) => setError(errorMessage(err)));
  const refresh = () => { load(); onChange?.(); };

  return (
    <div className="panel" data-testid="evidence-panel">
      <p className="small muted">SHA-256 proves the stored bytes are unchanged since upload. It does not prove a document is truthful or authentic.</p>
      <ErrorNote error={error} testId="evidence-error" />
      {result && (
        <div className={result.status === "MATCH" ? "notice ok" : "error-note"} role="status" data-testid="evidence-verify-result">
          <strong>{result.name}: {result.status}</strong>
          {result.status !== "MATCH" && <div className="mono small">Recorded {result.recorded_sha256 || "none"} / computed {result.computed_sha256 || "none"}</div>}
          <div className="small">{result.note}</div>
        </div>
      )}
      {!items ? (error ? null : <Spinner />) : items.length === 0 ? <p className="muted small" data-testid="evidence-empty">No evidence recorded yet.</p> : (
        <div className="table-wrap"><table className="table compact" data-testid="evidence-table">
          <thead><tr><th>Document</th><th>Status</th><th>SHA-256</th><th>Integrity</th><th /></tr></thead>
          <tbody>{items.map((e) => <EvidenceRow key={e.id} e={e} onVerify={verify} onDownload={download} onUploadVersion={openUpload} onHistory={openHistory} canVerify={can("evidence.verify") && e.has_file}
            canUpload={can("evidence.upload") && (!e.investigation_id || can("investigation.view"))} canHistory={can("evidence.view")} busy={busy} />)}</tbody>
        </table></div>
      )}
      <UploadVersionModal open={Boolean(upDoc)} doc={upDoc} returnFocusRef={triggerRef} onClose={() => setUpDoc(null)} onDone={() => onChange?.()} />
      <VersionHistoryDrawer open={Boolean(histDoc)} doc={histDoc} returnFocusRef={triggerRef} onClose={() => setHistDoc(null)} />
      {can("evidence.upload") && (projectId || investigationId) && <UploadForm projectId={projectId} investigationId={investigationId} onDone={refresh} />}
    </div>
  );
}
