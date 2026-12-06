import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Copy, Download, FileSpreadsheet, Upload } from "lucide-react";
import { errorMessage, useApi } from "../../shared/api";
import { invalidate, useFetch } from "../../shared/hooks";
import { Card, DataTable, Empty, ErrorNote, NoAccess, PageHeader, Skeleton, Stepper, Tag, formatDateTime, humanize, useToast } from "../../shared/ui";
import IssuesTable, { SeverityCards } from "./IssuesTable";
import DiffPanel from "./DiffPanel";
import { useCan } from "../../app/MeContext";
import "./ingestion.css";

const STEPS = [
  { label: "Upload", description: "Choose a workbook" },
  { label: "Review preview", description: "Check issues and changes" },
  { label: "Confirm", description: "Import to the register" },
];
const ALLOWED = [".xlsx", ".csv"];

function CopyHash({ value }) {
  const toast = useToast();
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); toast.success("SHA-256 copied"); } catch { toast.warn("Copy is not available in this browser"); }
  };
  return (
    <span className="hash-row" data-testid="batch-sha256">
      <span className="muted small">SHA-256</span> <code className="mono small hash">{value}</code>
      <button type="button" className="btn btn-ghost btn-sm" onClick={copy} aria-label="Copy SHA-256" data-testid="copy-sha256-btn"><Copy size={13} /> Copy</button>
    </span>
  );
}

function UploadBox({ onUploaded }) {
  const api = useApi();
  const input = useRef(null);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [drag, setDrag] = useState(false);

  const pick = (f) => {
    setError(null);
    if (!f) return setFile(null);
    if (!ALLOWED.some((ext) => f.name.toLowerCase().endsWith(ext))) {
      setFile(null);
      return setError({ code: "UNSUPPORTED_FILE_TYPE", message: "Only .xlsx workbooks or .csv project files can be imported.", details: [] });
    }
    setFile(f);
  };
  const onDrop = (e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); };

  const submit = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    const fd = new FormData();
    fd.append("file", file);
    try {
      const r = await api.post("/ingestion/preview", fd);
      setFile(null);
      if (input.current) input.current.value = "";
      onUploaded(r.data.data);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Step 1 · Upload a workbook for validation" subtitle="Nothing is saved to the register until you confirm in step 3." testId="upload-panel">
      <div className={`dropzone${drag ? " drag" : ""}`} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop} data-testid="dropzone">
        <FileSpreadsheet size={32} aria-hidden="true" />
        <p className="dropzone-title">Drag and drop a file here</p>
        <p className="muted small">.xlsx (sheets: Projects, Payments, Contractors, Progress, Documents) or a .csv of projects. Maximum 10 MB; the server rejects larger files.</p>
        <input ref={input} id="ingestion-file" className="sr-only" type="file" accept=".xlsx,.csv" onChange={(e) => pick(e.target.files?.[0] || null)} data-testid="ingestion-file-input" aria-label="Workbook file" aria-describedby="ingestion-preview-hint" />
        {file && <div className="dropzone-file" data-testid="selected-file"><FileSpreadsheet size={15} /> <strong>{file.name}</strong> <span className="muted small">{(file.size / 1024).toFixed(1)} KB</span></div>}
        <div className="dropzone-actions">
          <button type="button" className="btn btn-ghost" onClick={() => input.current?.click()} data-testid="choose-file-btn">Choose file</button>
          <button type="button" className="btn btn-primary" disabled={!file || busy} onClick={submit} data-testid="ingestion-preview-btn">
            <Upload size={15} /> {busy ? "Validating…" : "Validate & preview"}
          </button>
        </div>
        <p className="muted small" id="ingestion-preview-hint" data-testid="ingestion-preview-hint">{busy ? "Validating your file..." : file ? "Ready. Validating does not save anything to the register." : "Choose a file first to enable Validate & preview."}</p>
      </div>
      <div className="sr-only" aria-live="polite">{busy ? "Validating the workbook" : ""}</div>
      <ErrorNote error={error} testId="upload-error" />
      <div className="sample-links" data-testid="sample-links">
        <a className="sample-link" href="/sample_data/synthetic_mplads_workbook.xlsx" download data-testid="sample-workbook-link">
          <Download size={18} aria-hidden="true" />
          <span><strong>Synthetic sample workbook</strong><span className="muted small">A first import into an empty register: mostly new records, plus a few deliberate errors and warnings to show validation.</span></span>
        </a>
        <a className="sample-link" href="/sample_data/synthetic_mplads_workbook_corrected.xlsx" download data-testid="sample-workbook-corrected-link">
          <Download size={18} aria-hidden="true" />
          <span><strong>Corrected sample workbook</strong><span className="muted small">Upload it after the first one to see the diff: new, updated, unchanged, conflicting and potentially removed records.</span></span>
        </a>
      </div>
    </Card>
  );
}

function SheetSummary({ sheets }) {
  const names = ["projects", "payments", "contractors", "progress", "documents"];
  return (
    <div className="sheet-grid" data-testid="sheet-summary">
      {names.map((n) => {
        const s = sheets?.[n];
        return (
          <div className="sheet-card" key={n} data-testid={`sheet-summary-${n}`}>
            <div className="sheet-name">{humanize(n)}</div>
            {s ? (
              <>
                <div className="sheet-big num">{s.accepted}<span className="muted small"> / {s.total} accepted</span></div>
                <div className="small"><span className="sev-error">{s.rejected} rejected</span>{s.skipped ? ` · ${s.skipped} reused` : ""} · <span className="sev-warning">{s.warnings} warnings</span></div>
              </>
            ) : <div className="muted small">Not provided</div>}
          </div>
        );
      })}
    </div>
  );
}

function SuccessSummary({ batch }) {
  const canRun = useCan()("risk.run");
  const c = batch.summary?.created || {};
  const added = ["projects", "payments", "progress", "documents"].reduce((n, k) => n + (c[k] || 0), 0);
  return (
    <div className="success-card" data-testid="import-success">
      <CheckCircle2 size={36} className="sev-info" aria-hidden="true" />
      <h3 className="section-title">Import complete</h3>
      <p className="notice ok" data-testid="batch-confirmed-note">
        Confirmed {formatDateTime(batch.confirmed_at)}. Added {added} record{added === 1 ? "" : "s"}, updated {c.updated || 0}, withdrawn {c.withdrawn || 0}, conflicts skipped {c.conflicting_skipped || 0}. Rejected rows were not saved.
      </p>
      <div className="success-links">
        <Link className="btn btn-primary" to="/projects" data-testid="goto-projects-link">View projects</Link>
        <Link className="btn btn-ghost" to="/risk-queue" data-testid="goto-risk-queue-link">{canRun ? "Run risk analysis" : "Open risk queue"}</Link>
        <Link className="btn btn-ghost" to="/ingestion" data-testid="upload-another-link">Upload another file</Link>
      </div>
    </div>
  );
}

function BatchView({ batch, onConfirmed, duplicateOf }) {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [options, setOptions] = useState({ apply_updates: false, withdraw_missing: false });
  const s = batch.summary;
  const confirmed = batch.status === "CONFIRMED";
  const newRows = s.diff ? Object.values(s.diff).reduce((n, c) => n + c.new, 0) : s.accepted_rows;

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.post(`/ingestion/${batch.id}/confirm`, options);
      onConfirmed(r.data.data);
    } catch (err) {
      const e = errorMessage(err);
      setError(e);
      if (err?.response?.status === 409) {
        // Already confirmed (double click / second tab) or records changed: refresh the batch state.
        api.get(`/ingestion/${batch.id}`).then((r) => onConfirmed(r.data.data, { silent: true })).catch(() => {});
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid="batch-view">
      <Card testId="batch-card">
        <div className="batch-head">
          <div>
            <p className="kicker">Import batch <span className="mono">{batch.id}</span></p>
            <h2 className="panel-title">{batch.original_filename}</h2>
            <p className="small muted">{(batch.file_size / 1024).toFixed(1)} KB</p>
            <CopyHash value={batch.file_sha256} />
          </div>
          <Tag tone={confirmed ? "ok" : "info"} testId="batch-status">{confirmed ? "Confirmed" : "Preview — not yet imported"}</Tag>
        </div>
        {!confirmed && duplicateOf && (
          <div className="notice warn" role="status" data-testid="same-file-warning">
            <AlertTriangle size={15} /> This exact file (same SHA-256) was already uploaded on {formatDateTime(duplicateOf.uploaded_at)} ({humanize(duplicateOf.status)}). Importing it again will typically find nothing new.
          </div>
        )}
        <SeverityCards s={s} />
        <div className="totals" data-testid="batch-totals">
          <span><strong className="num">{s.accepted_rows}</strong> rows accepted</span>
          <span className="sev-error"><strong className="num">{s.rejected_rows}</strong> rows rejected</span>
          <span className="sev-error"><strong className="num">{s.error_count}</strong> errors</span>
          <span className="sev-warning"><strong className="num">{s.warning_count}</strong> warnings</span>
          <span className="sev-info"><strong className="num">{s.info_count}</strong> info</span>
        </div>
        <SheetSummary sheets={s.sheets} />
        {s.blocking_errors?.length > 0 && <div className="error-note" role="alert" data-testid="blocking-errors">{s.blocking_errors.join(" ")}</div>}
      </Card>

      <DiffPanel batch={batch} options={options} setOptions={setOptions} confirmed={confirmed} />

      <Card title={confirmed ? "Step 3 · Import confirmed" : "Step 3 · Confirm import"} testId="confirm-card">
        {confirmed ? <SuccessSummary batch={batch} /> : (
          <div className="confirm-bar">
            <p className="small muted">Confirming adds {newRows} new record{newRows === 1 ? "" : "s"}{options.apply_updates ? ", applies the selected updates" : ""}{options.withdraw_missing ? ", marks missing records withdrawn" : ""} in one transaction. Rejected rows are never saved.{!s.can_confirm && " Resolve the blocking issues above and upload again to enable this step."}</p>
            <button className="btn btn-primary" disabled={!s.can_confirm || busy} onClick={confirm} data-testid="ingestion-confirm-btn">
              {busy ? "Importing…" : "Confirm import"}
            </button>
          </div>
        )}
        <ErrorNote error={error} testId="confirm-error" />
        {error?.code === "INVALID_STATE_TRANSITION" && <p className="notice warn small" data-testid="confirm-409-note">This batch can no longer be confirmed as previewed. If it was already confirmed it now shows as confirmed; otherwise upload the workbook again for a fresh preview.</p>}
      </Card>

      <IssuesTable issues={batch.issues || []} truncated={batch.issues_truncated} />
    </div>
  );
}

function History({ rows, error }) {
  const navigate = useNavigate();
  if (error) return <ErrorNote error={error} testId="history-error" />;
  if (!rows) return <Skeleton lines={3} />;
  if (!rows.length) return <Empty title="No uploads yet" testId="history-empty">Your previews and imports will be listed here.</Empty>;
  return (
    <DataTable compact caption="Recent uploads" testId="ingestion-history">
      <thead><tr><th>Uploaded</th><th>File</th><th>Status</th><th className="right">Accepted</th><th className="right">Rejected</th><th className="right">Warnings</th></tr></thead>
      <tbody>
        {rows.map((b) => (
          <tr key={b.id} className="clickable" tabIndex={0} onClick={() => navigate(`/ingestion/${b.id}`)} onKeyDown={(e) => { if (e.key === "Enter") navigate(`/ingestion/${b.id}`); }} data-testid={`history-row-${b.id}`}>
            <td>{formatDateTime(b.uploaded_at)}</td><td>{b.original_filename}</td>
            <td><Tag tone={b.status === "CONFIRMED" ? "ok" : "info"}>{humanize(b.status)}</Tag></td>
            <td className="right num">{b.accepted_rows}</td><td className="right num">{b.rejected_rows}</td><td className="right num">{b.warning_count}</td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

export default function IngestionPage() {
  const can = useCan();
  if (!can("ingestion.upload")) {
    return (
      <div className="page" data-testid="ingestion-page">
        <PageHeader kicker="Ingestion" title="Data ingestion" />
        <NoAccess title="Your role can't import data" allowed="District Authority, District Auditor" testId="ingestion-forbidden">Workbook imports are limited to those roles. You can still open the register and risk queue.</NoAccess>
      </div>
    );
  }
  return <IngestionWorkspace />;
}

function IngestionWorkspace() {
  const { batchId } = useParams();
  const api = useApi();
  const navigate = useNavigate();
  const [batch, setBatch] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const hist = useFetch("/ingestion", { page_size: 20 });
  const history = useMemo(() => ({ rows: hist.data, error: hist.error }), [hist.data, hist.error]);

  const loadBatch = useCallback(() => {
    if (!batchId) { setBatch(null); return; }
    setLoading(true);
    api.get(`/ingestion/${batchId}`).then((r) => { setBatch(r.data.data); setError(null); }).catch((e) => setError(errorMessage(e))).finally(() => setLoading(false));
  }, [api, batchId]);
  useEffect(loadBatch, [loadBatch]);

  const show = (b, opts) => { setBatch(b); invalidate("/ingestion");
    if (b.status === "CONFIRMED") { invalidate("/projects"); invalidate("/dashboard"); invalidate("/risk-queue"); }
    if (!opts?.silent || b.id !== batchId) navigate(`/ingestion/${b.id}`); };
  const duplicateOf = batch && history.rows?.find((h) => h.id !== batch.id && h.file_sha256 && h.file_sha256 === batch.file_sha256);
  const step = !batch ? 0 : batch.status === "CONFIRMED" ? 3 : 1;

  return (
    <div className="page" data-testid="ingestion-page">
      <PageHeader kicker="Ingestion" title="Validate before anything is imported" />
      <div className="ing-steps"><Stepper steps={STEPS} current={step} /></div>
      <UploadBox onUploaded={show} />
      <ErrorNote error={error} />
      {loading && !batch && <Skeleton lines={4} />}
      {batch && <BatchView key={batch.id + batch.status} batch={batch} onConfirmed={show} duplicateOf={duplicateOf} />}
      <section className="section"><h2 className="section-title">Your recent uploads</h2><History rows={history.rows} error={history.error} /></section>
    </div>
  );
}
