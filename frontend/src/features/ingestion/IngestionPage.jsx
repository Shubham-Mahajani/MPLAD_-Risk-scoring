import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { CheckCircle2, Download, Upload } from "lucide-react";
import { errorMessage, useApi } from "../../shared/api";
import { Empty, ErrorNote, PageHeader, Spinner, Tag, formatDateTime, humanize } from "../../shared/ui";
import IssuesTable from "./IssuesTable";
import DiffPanel from "./DiffPanel";
import { useCan } from "../../app/MeContext";

function UploadBox({ onUploaded }) {
  const api = useApi();
  const input = useRef(null);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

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
    <div className="panel upload" data-testid="upload-panel">
      <div>
        <h2 className="panel-title">Upload a workbook for validation</h2>
        <p className="muted small">.xlsx (sheets: Projects, Payments, Contractors, Progress, Documents) or a .csv of projects. Max 10 MB. Nothing is saved to the register until you confirm.</p>
      </div>
      <div className="upload-row">
        <input ref={input} type="file" accept=".xlsx,.csv" onChange={(e) => setFile(e.target.files?.[0] || null)} data-testid="ingestion-file-input" />
        <button className="btn btn-primary" disabled={!file || busy} onClick={submit} data-testid="ingestion-preview-btn">
          <Upload size={15} /> {busy ? "Validating…" : "Validate & preview"}
        </button>
        <a className="btn btn-ghost" href="/sample_data/synthetic_mplads_workbook.xlsx" download data-testid="sample-workbook-link">
          <Download size={15} /> Synthetic sample workbook
        </a>
      </div>
      <ErrorNote error={error} testId="upload-error" />
    </div>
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

function BatchView({ batch, onConfirmed }) {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [options, setOptions] = useState({ apply_updates: false, withdraw_missing: false });
  const s = batch.summary;
  const confirmed = batch.status === "CONFIRMED";
  const newRows = s.diff ? Object.values(s.diff).reduce((n, c) => n + c.new, 0) : s.accepted_rows;
  const created = s.created;

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post(`/ingestion/${batch.id}/confirm`, options);
      onConfirmed(r.data.data);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel" data-testid="batch-view">
      <div className="batch-head">
        <div>
          <p className="kicker">Import batch <span className="mono">{batch.id}</span></p>
          <h2 className="panel-title">{batch.original_filename}</h2>
          <p className="mono small muted hash" data-testid="batch-sha256">SHA-256 {batch.file_sha256} · {(batch.file_size / 1024).toFixed(1)} KB</p>
        </div>
        <Tag tone={confirmed ? "ok" : "info"} testId="batch-status">{confirmed ? "Confirmed" : "Preview — not yet imported"}</Tag>
      </div>
      <div className="totals" data-testid="batch-totals">
        <span><strong className="num">{s.accepted_rows}</strong> rows accepted</span>
        <span className="sev-error"><strong className="num">{s.rejected_rows}</strong> rows rejected</span>
        <span className="sev-error"><strong className="num">{s.error_count}</strong> errors</span>
        <span className="sev-warning"><strong className="num">{s.warning_count}</strong> warnings</span>
        <span className="sev-info"><strong className="num">{s.info_count}</strong> info</span>
      </div>
      <SheetSummary sheets={s.sheets} />
      {s.blocking_errors?.length > 0 && <div className="error-note" data-testid="blocking-errors">{s.blocking_errors.join(" ")}</div>}
      <DiffPanel batch={batch} options={options} setOptions={setOptions} confirmed={confirmed} />
      {confirmed ? (
        <p className="notice ok" data-testid="batch-confirmed-note"><CheckCircle2 size={15} /> Confirmed {formatDateTime(batch.confirmed_at)}.
          {created && ` Created ${["projects", "payments", "progress", "documents"].reduce((n, k) => n + (created[k] || 0), 0)} records, updated ${created.updated || 0}, withdrawn ${created.withdrawn || 0}, conflicts skipped ${created.conflicting_skipped || 0}.`}
          {" "}Rejected rows were not saved.</p>
      ) : (
        <div className="confirm-bar">
          <p className="small muted">Confirming adds {newRows} new records{options.apply_updates ? ", applies the selected updates" : ""}{options.withdraw_missing ? ", marks missing records withdrawn" : ""} in one transaction. Rejected rows are never saved.</p>
          <button className="btn btn-primary" disabled={!s.can_confirm || busy} onClick={confirm} data-testid="ingestion-confirm-btn">
            {busy ? "Importing…" : "Confirm import"}
          </button>
        </div>
      )}
      <ErrorNote error={error} testId="confirm-error" />
      <IssuesTable issues={batch.issues || []} truncated={batch.issues_truncated} />
    </div>
  );
}

function History({ refreshKey }) {
  const api = useApi();
  const navigate = useNavigate();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { api.get("/ingestion", { params: { page_size: 10 } }).then((r) => setRows(r.data.data)).catch((e) => setError(errorMessage(e))); }, [api, refreshKey]);
  if (error) return <ErrorNote error={error} testId="history-error" />;
  if (!rows) return <Spinner />;
  if (!rows.length) return <Empty title="No uploads yet" testId="history-empty">Your previews and imports will be listed here.</Empty>;
  return (
    <div className="table-wrap">
      <table className="table compact" data-testid="ingestion-history-table">
        <thead><tr><th>Uploaded</th><th>File</th><th>Status</th><th className="right">Accepted</th><th className="right">Rejected</th><th className="right">Warnings</th></tr></thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.id} className="clickable" onClick={() => navigate(`/ingestion/${b.id}`)} data-testid={`history-row-${b.id}`}>
              <td>{formatDateTime(b.uploaded_at)}</td><td>{b.original_filename}</td>
              <td><Tag tone={b.status === "CONFIRMED" ? "ok" : "info"}>{humanize(b.status)}</Tag></td>
              <td className="right num">{b.accepted_rows}</td><td className="right num">{b.rejected_rows}</td><td className="right num">{b.warning_count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function IngestionPage() {
  const can = useCan();
  if (!can("ingestion.upload")) {
    return (
      <div className="page" data-testid="ingestion-page">
        <PageHeader kicker="Ingestion" title="Data ingestion" />
        <Empty title="Your role cannot import data" testId="ingestion-forbidden">Workbook imports are limited to District Authority and District Auditor roles.</Empty>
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
  const [refreshKey, setRefreshKey] = useState(0);

  const loadBatch = useCallback(() => {
    if (!batchId) return setBatch(null);
    api.get(`/ingestion/${batchId}`).then((r) => { setBatch(r.data.data); setError(null); }).catch((e) => setError(errorMessage(e)));
  }, [api, batchId]);
  useEffect(loadBatch, [loadBatch]);

  const show = (b) => { setBatch(b); setRefreshKey((k) => k + 1); navigate(`/ingestion/${b.id}`); };
  return (
    <div className="page" data-testid="ingestion-page">
      <PageHeader kicker="Ingestion" title="Validate before anything is imported" />
      <UploadBox onUploaded={show} />
      <ErrorNote error={error} />
      {batch && <BatchView batch={batch} onConfirmed={show} />}
      <section className="section"><h2 className="section-title">Your recent uploads</h2><History refreshKey={refreshKey} /></section>
    </div>
  );
}
