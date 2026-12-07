import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Copy, Download, FileSpreadsheet, Upload } from "lucide-react";
import { errorMessage, useApi } from "../../shared/api";
import { invalidate, useFetch } from "../../shared/hooks";
import { Card, DataTable, Empty, ErrorNote, NoAccess, FormErrorSummary, PageHeader, Skeleton, Stepper, Tag, formatDateTime, humanize, useToast } from "../../shared/ui";
import IssuesTable, { SeverityCards } from "./IssuesTable";
import DiffPanel from "./DiffPanel";
import { useCan } from "../../app/MeContext";
import { useLang } from "../../app/lang";
import "./ingestion.css";

const ALLOWED = [".xlsx", ".csv"];
const SHEET_KEYS = {
  projects: "ingSheetProjects",
  payments: "ingSheetPayments",
  contractors: "ingSheetContractors",
  progress: "ingSheetProgress",
  documents: "ingSheetDocuments",
};

function CopyHash({ value }) {
  const { t } = useLang();
  const toast = useToast();
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); toast.success(t("ingCopyShaOk")); } catch { toast.warn(t("ingCopyUnavailable")); }
  };
  return (
    <span className="hash-row" data-testid="batch-sha256">
      <span className="muted small">SHA-256</span> <code className="mono small hash">{value}</code>
      <button type="button" className="btn btn-ghost btn-sm" onClick={copy} aria-label={t("ingCopyShaAria")} data-testid="copy-sha256-btn"><Copy size={13} /> {t("rpCopy")}</button>
    </span>
  );
}

function UploadBox({ onUploaded }) {
  const api = useApi();
  const { t } = useLang();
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
      return setError({ code: "UNSUPPORTED_FILE_TYPE", message: t("ingUnsupportedFile"), details: [] });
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
    <Card title={t("ingUploadCardTitle")} subtitle={t("ingUploadCardSub")} testId="upload-panel">
      <div className={`dropzone${drag ? " drag" : ""}`} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop} data-testid="dropzone">
        <FileSpreadsheet size={32} aria-hidden="true" />
        <p className="dropzone-title">{t("ingDropTitle")}</p>
        <p className="muted small">{t("ingDropHelp")}</p>
        <input ref={input} id="ingestion-file" className="sr-only" tabIndex={-1} type="file" accept=".xlsx,.csv" onChange={(e) => pick(e.target.files?.[0] || null)} data-testid="ingestion-file-input" aria-label={t("ingFileInputAria")} aria-describedby="ingestion-preview-hint" />
        {file && <div className="dropzone-file" data-testid="selected-file"><FileSpreadsheet size={15} /> <strong>{file.name}</strong> <span className="muted small">{(file.size / 1024).toFixed(1)} KB</span></div>}
        <div className="dropzone-actions">
          <button type="button" className="btn btn-ghost" onClick={() => input.current?.click()} data-testid="choose-file-btn">{t("ingChooseFile")}</button>
          <button type="button" className="btn btn-primary" disabled={!file || busy} onClick={submit} data-testid="ingestion-preview-btn">
            <Upload size={15} /> {busy ? t("ingValidating") : t("ingValidatePreview")}
          </button>
        </div>
        <p className="muted small" id="ingestion-preview-hint" data-testid="ingestion-preview-hint">{busy ? t("ingHintBusy") : file ? t("ingHintReady") : t("ingHintPick")}</p>
      </div>
      <div className="sr-only" aria-live="polite">{busy ? t("ingSrValidating") : ""}</div>
      {error?.code === "UNSUPPORTED_FILE_TYPE"
        ? <FormErrorSummary errors={[{ id: "ingestion-file", message: error.message }]} testId="upload-error" />
        : <ErrorNote error={error} testId="upload-error" />}
      <div className="sample-links" data-testid="sample-links">
        <a className="sample-link" href="/sample_data/synthetic_mplads_workbook.xlsx" download data-testid="sample-workbook-link">
          <Download size={18} aria-hidden="true" />
          <span><strong>{t("ingSample1Title")}</strong><span className="muted small">{t("ingSample1Body")}</span></span>
        </a>
        <a className="sample-link" href="/sample_data/synthetic_mplads_workbook_corrected.xlsx" download data-testid="sample-workbook-corrected-link">
          <Download size={18} aria-hidden="true" />
          <span><strong>{t("ingSample2Title")}</strong><span className="muted small">{t("ingSample2Body")}</span></span>
        </a>
      </div>
    </Card>
  );
}

function SheetSummary({ sheets }) {
  const { t } = useLang();
  const names = ["projects", "payments", "contractors", "progress", "documents"];
  return (
    <div className="sheet-grid" data-testid="sheet-summary">
      {names.map((n) => {
        const s = sheets?.[n];
        return (
          <div className="sheet-card" key={n} data-testid={`sheet-summary-${n}`}>
            <div className="sheet-name">{t(SHEET_KEYS[n])}</div>
            {s ? (
              <>
                <div className="sheet-big num">{s.accepted}<span className="muted small">{t("ingAcceptedSuffix", { total: s.total })}</span></div>
                <div className="small"><span className="sev-error">{t("ingRejectedCount", { n: s.rejected })}</span>{s.skipped ? t("ingReusedSuffix", { n: s.skipped }) : ""} · <span className="sev-warning">{t("ingWarningsCount", { n: s.warnings })}</span></div>
              </>
            ) : <div className="muted small">{t("projNotProvided")}</div>}
          </div>
        );
      })}
    </div>
  );
}

function SuccessSummary({ batch, focusOnMount }) {
  const ref = useRef(null);
  useEffect(() => { if (focusOnMount) ref.current?.focus(); }, [focusOnMount]);
  const canRun = useCan()("risk.run");
  const { t } = useLang();
  const c = batch.summary?.created || {};
  const added = ["projects", "payments", "progress", "documents"].reduce((n, k) => n + (c[k] || 0), 0);
  return (
    <div className="success-card" ref={ref} tabIndex={-1} role="status" data-testid="import-success">
      <CheckCircle2 size={36} className="sev-info" aria-hidden="true" />
      <h3 className="section-title">{t("ingSuccessTitle")}</h3>
      <p className="notice ok" data-testid="batch-confirmed-note">
        {t("ingSuccessNote", {
          when: formatDateTime(batch.confirmed_at), added,
          recUnit: t(added === 1 ? "ingRecSingle" : "ingRecPlural"),
          updated: c.updated || 0, withdrawn: c.withdrawn || 0, skipped: c.conflicting_skipped || 0,
        })}
      </p>
      <div className="success-links">
        <Link className="btn btn-primary" to="/projects" data-testid="goto-projects-link">{t("ingViewProjects")}</Link>
        <Link className="btn btn-ghost" to="/risk-queue" data-testid="goto-risk-queue-link">{canRun ? t("ingRunRisk") : t("ingOpenQueue")}</Link>
        <Link className="btn btn-ghost" to="/ingestion" data-testid="upload-another-link">{t("ingUploadAnother")}</Link>
      </div>
    </div>
  );
}

function BatchView({ batch, onConfirmed, duplicateOf, focusResult }) {
  const api = useApi();
  const { t } = useLang();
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
        api.get(`/ingestion/${batch.id}`).then((r) => onConfirmed(r.data.data, { silent: true })).catch(() => {});
      }
    } finally {
      setBusy(false);
    }
  };

  const dupStatusKey = duplicateOf ? `pill${String(duplicateOf.status || "").toUpperCase()}` : null;
  const dupStatus = dupStatusKey && t(dupStatusKey) !== dupStatusKey ? t(dupStatusKey) : humanize(duplicateOf?.status);

  return (
    <div data-testid="batch-view">
      <Card testId="batch-card">
        <div className="batch-head">
          <div>
            <p className="kicker">{t("ingBatchKicker")} <span className="mono">{batch.id}</span></p>
            <h2 className="panel-title">{batch.original_filename}</h2>
            <p className="small muted">{(batch.file_size / 1024).toFixed(1)} KB</p>
            <CopyHash value={batch.file_sha256} />
          </div>
          <Tag tone={confirmed ? "ok" : "info"} testId="batch-status">{confirmed ? t("ingBatchConfirmed") : t("ingBatchPreviewStatus")}</Tag>
        </div>
        {!confirmed && duplicateOf && (
          <div className="notice warn" role="status" data-testid="same-file-warning">
            <AlertTriangle size={15} /> {t("ingDuplicateWarn", { when: formatDateTime(duplicateOf.uploaded_at), status: dupStatus })}
          </div>
        )}
        <SeverityCards s={s} />
        <div className="totals" data-testid="batch-totals">
          <span><strong className="num">{s.accepted_rows}</strong> {t("ingRowsAccepted")}</span>
          <span className="sev-error"><strong className="num">{s.rejected_rows}</strong> {t("ingRowsRejected")}</span>
          <span className="sev-error"><strong className="num">{s.error_count}</strong> {t("ingErrorsWord")}</span>
          <span className="sev-warning"><strong className="num">{s.warning_count}</strong> {t("ingWarningsWord")}</span>
          <span className="sev-info"><strong className="num">{s.info_count}</strong> {t("ingInfoWord")}</span>
        </div>
        <SheetSummary sheets={s.sheets} />
        {s.blocking_errors?.length > 0 && <div className="error-note" role="alert" data-testid="blocking-errors">{s.blocking_errors.join(" ")}</div>}
      </Card>

      <DiffPanel batch={batch} options={options} setOptions={setOptions} confirmed={confirmed} />

      <Card title={confirmed ? t("ingStep3Confirmed") : t("ingStep3Pending")} testId="confirm-card">
        {confirmed ? <SuccessSummary batch={batch} focusOnMount={focusResult} /> : (
          <div className="confirm-bar">
            <p className="small muted">
              {t("ingConfirmBody", {
                n: newRows,
                recUnit: t(newRows === 1 ? "ingRecSingle" : "ingRecPlural"),
                updates: options.apply_updates ? t("ingConfirmUpdatesOpt") : "",
                withdraw: options.withdraw_missing ? t("ingConfirmWithdrawOpt") : "",
                blocked: !s.can_confirm ? t("ingConfirmBlockedOpt") : "",
              })}
            </p>
            <button className="btn btn-primary" disabled={!s.can_confirm || busy} onClick={confirm} data-testid="ingestion-confirm-btn">
              {busy ? t("ingImporting") : t("ingConfirmBtn")}
            </button>
          </div>
        )}
        <ErrorNote error={error} testId="confirm-error" />
        {error?.code === "INVALID_STATE_TRANSITION" && <p className="notice warn small" data-testid="confirm-409-note">{t("ingConfirm409Note")}</p>}
      </Card>

      <IssuesTable issues={batch.issues || []} truncated={batch.issues_truncated} />
    </div>
  );
}

function History({ rows, error }) {
  const navigate = useNavigate();
  const { t } = useLang();
  if (error) return <ErrorNote error={error} testId="history-error" />;
  if (!rows) return <Skeleton lines={3} />;
  if (!rows.length) return <Empty title={t("ingHistoryEmptyTitle")} testId="history-empty">{t("ingHistoryEmptyBody")}</Empty>;
  const batchStatus = (st) => {
    const k = `pill${String(st || "").toUpperCase()}`;
    return t(k) !== k ? t(k) : humanize(st);
  };
  return (
    <DataTable compact caption={t("ingHistoryCaption")} testId="ingestion-history">
      <thead><tr><th>{t("ingColUploaded")}</th><th>{t("ingColFile")}</th><th>{t("projColStatus")}</th><th className="right">{t("ingColAccepted")}</th><th className="right">{t("ingColRejected")}</th><th className="right">{t("ingColWarnings")}</th></tr></thead>
      <tbody>
        {rows.map((b) => (
          <tr key={b.id} className="clickable" onClick={() => navigate(`/ingestion/${b.id}`)} data-testid={`history-row-${b.id}`}>
            <td><Link className="row-link cell-chip" to={`/ingestion/${b.id}`} data-testid={`history-link-${b.id}`}>{formatDateTime(b.uploaded_at)}</Link></td><td className="hist-file" title={b.original_filename}>{b.original_filename}</td>
            <td><Tag tone={b.status === "CONFIRMED" ? "ok" : "info"}>{batchStatus(b.status)}</Tag></td>
            <td className="right num">{b.accepted_rows}</td><td className="right num">{b.rejected_rows}</td><td className="right num">{b.warning_count}</td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

export default function IngestionPage() {
  const can = useCan();
  const { t } = useLang();
  if (!can("ingestion.upload")) {
    return (
      <div className="page" data-testid="ingestion-page">
        <PageHeader kicker={t("ingPageKicker")} title={t("ingestion")} />
        <NoAccess title={t("ingForbiddenTitle")} allowed={t("ingForbiddenAllowed")} testId="ingestion-forbidden">{t("ingForbiddenBody")}</NoAccess>
      </div>
    );
  }
  return <IngestionWorkspace />;
}

function IngestionWorkspace() {
  const { batchId } = useParams();
  const api = useApi();
  const { t } = useLang();
  const navigate = useNavigate();
  const [batch, setBatch] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [justConfirmed, setJustConfirmed] = useState(null);
  const [announce, setAnnounce] = useState("");
  const hist = useFetch("/ingestion", { page_size: 20 });
  const history = useMemo(() => ({ rows: hist.data, error: hist.error }), [hist.data, hist.error]);

  const loadBatch = useCallback(() => {
    if (!batchId) { setBatch(null); return; }
    setLoading(true);
    api.get(`/ingestion/${batchId}`).then((r) => { setBatch(r.data.data); setError(null); }).catch((e) => setError(errorMessage(e))).finally(() => setLoading(false));
  }, [api, batchId]);
  useEffect(loadBatch, [loadBatch]);

  const show = (b, opts) => {
    if (b.status === "CONFIRMED" && batch?.status !== "CONFIRMED" && !opts?.silent) { setJustConfirmed(b.id); setAnnounce(t("ingSuccessTitle")); }
    else setJustConfirmed(null);
    setBatch(b); invalidate("/ingestion");
    if (b.status === "CONFIRMED") { invalidate("/projects"); invalidate("/dashboard"); invalidate("/risk-queue"); }
    if (!opts?.silent || b.id !== batchId) navigate(`/ingestion/${b.id}`); };
  const duplicateOf = batch && history.rows?.find((h) => h.id !== batch.id && h.file_sha256 && h.file_sha256 === batch.file_sha256);
  const step = !batch ? 0 : batch.status === "CONFIRMED" ? 3 : 1;
  const steps = useMemo(() => [
    { label: t("ingStepUpload"), description: t("ingStepUploadDesc") },
    { label: t("ingStepReview"), description: t("ingStepReviewDesc") },
    { label: t("ingStepConfirm"), description: t("ingStepConfirmDesc") },
  ], [t]);

  return (
    <div className="page" data-testid="ingestion-page">
      <PageHeader kicker={t("ingPageKicker")} title={t("ingWorkspaceTitle")} />
      <div className="ing-steps"><Stepper steps={steps} current={step} /></div>
      <UploadBox onUploaded={show} />
      <ErrorNote error={error} />
      {loading && !batch && <Skeleton lines={4} />}
      {batch && <BatchView key={batch.id + batch.status} batch={batch} onConfirmed={show} duplicateOf={duplicateOf} focusResult={justConfirmed === batch.id} />}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{announce}</div>
      <section className="section"><h2 className="section-title">{t("ingRecentUploads")}</h2><History rows={history.rows} error={history.error} /></section>
    </div>
  );
}
