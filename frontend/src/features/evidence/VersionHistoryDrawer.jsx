import { useState } from "react";
import { Copy, Download, ShieldCheck } from "lucide-react";
import { errorMessage, useApi } from "../../shared/api";
import { invalidate, useFetch } from "../../shared/hooks";
import { useTx } from "../../shared/tx";
import { Button, Callout, Drawer, Skeleton, Tag, formatDateTime, useToast } from "../../shared/ui";
import { useCan } from "../../app/MeContext";
import { VersionChip, formatBytes, saveBlob, shortHash } from "./versionUtils";

const VERIFY_TONE = { MATCH: "ok", MISMATCH: "crit", MISSING: "warn" };

function VersionItem({ v, canVerify, canDownload, result, busy, onVerify, onDownload, onCopy }) {
  const tx = useTx();
  const status = result?.status || v.last_verify_status;
  const hasFile = !v.is_reference_only && Boolean(v.sha256 || v.file_size);
  return (
    <li className={`ev-vitem${v.is_current ? " is-current" : ""}`} data-testid={`evidence-version-item-${v.version}`}>
      <div className="ev-vitem-head">
        <VersionChip version={v.version} current={v.is_current} />
        <span className="small muted">{formatDateTime(v.uploaded_at)}</span>
      </div>
      <div className="ev-wrap"><strong>{v.original_filename}</strong>{v.is_reference_only && <> <Tag tone="warn">{tx("evidence.version.refOnly", "Reference only")}</Tag></>}</div>
      <div className="small muted">
        {formatBytes(v.file_size)} · {tx("evidence.version.uploadedBy", "Uploaded by {name}", { name: v.uploaded_by?.display_name || tx("evidence.version.unknownUser", "unknown user") })}
      </div>
      {v.sha256 ? (
        <div className="ev-hashrow">
          <span className="mono small" title={v.sha256} data-testid={`evidence-version-hash-${v.version}`}>{shortHash(v.sha256)}</span>
          <button type="button" className="btn btn-ghost btn-sm ev-copy" onClick={() => onCopy(v)} aria-label={tx("evidence.version.copyHash", "Copy SHA-256 of version {n}", { n: v.version })} data-testid={`evidence-version-copy-${v.version}`}>
            <Copy size={12} aria-hidden="true" /> {tx("evidence.version.copy", "Copy")}
          </button>
        </div>
      ) : <div className="small muted">{tx("evidence.version.noFingerprint", "No fingerprint (reference only)")}</div>}
      {v.change_note && <p className="ev-note small" data-testid={`evidence-version-note-${v.version}`}>{tx("evidence.version.noteLabel", "Change note")}: {v.change_note}</p>}
      {status && (
        <div className="ev-vres" role="status">
          <Tag tone={VERIFY_TONE[status]} testId={`evidence-version-status-${v.version}`}>{status}</Tag>
          <span className="small muted"> {formatDateTime(result ? new Date().toISOString() : v.last_verified_at)}</span>
          {status !== "MATCH" && result && (
            <div className="mono small ev-wrap">
              {tx("evidence.version.recorded", "Recorded")} {result.recorded_sha256 || tx("evidence.version.none", "none")}<br />
              {tx("evidence.version.computed", "Computed")} {result.computed_sha256 || tx("evidence.version.none", "none")}
            </div>
          )}
        </div>
      )}
      <div className="ev-vactions">
        {canDownload && hasFile && <Button variant="ghost" size="sm" className="btn-equal" icon={Download} onClick={() => onDownload(v)} data-testid={`evidence-version-download-${v.version}`}>{tx("evidence.version.download", "Download")}</Button>}
        {canVerify && hasFile && <Button variant="ghost" size="sm" className="btn-equal" icon={ShieldCheck} loading={busy === v.id} onClick={() => onVerify(v)} data-testid={`evidence-version-verify-${v.version}`}>{tx("evidence.version.verify", "Verify hash")}</Button>}
      </div>
    </li>
  );
}

export default function VersionHistoryDrawer({ open, doc, onClose, returnFocusRef }) {
  const tx = useTx();
  const api = useApi();
  const can = useCan();
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const [results, setResults] = useState({});
  const [actionError, setActionError] = useState(null);
  const res = useFetch(doc ? `/evidence/${doc.id}/versions` : null, undefined, { enabled: Boolean(open && doc) });
  const canView = can("evidence.view");

  const close = () => {
    onClose();
    const el = returnFocusRef?.current;
    if (el) setTimeout(() => el.focus?.(), 0);
  };
  const verify = async (v) => {
    setBusy(v.id); setActionError(null);
    try {
      const r = await api.post(`/evidence/${v.id}/verify`);
      setResults((m) => ({ ...m, [v.id]: r.data.data }));
      invalidate("/evidence");
      invalidate("/audit-events");
    } catch (err) { setActionError(errorMessage(err).message); } finally { setBusy(null); }
  };
  const download = (v) => saveBlob(api, `/evidence/${v.id}/download`, v.original_filename).catch((err) => setActionError(errorMessage(err).message));
  const copy = async (v) => {
    try { await navigator.clipboard.writeText(v.sha256); toast.success(tx("evidence.version.copied", "SHA-256 of v{n} copied.", { n: v.version })); }
    catch { toast.error(tx("evidence.version.copyFail", "Could not copy. Select the hash and copy it manually.")); }
  };

  const rows = Array.isArray(res.data) ? res.data : null;
  const forbidden = !canView || res.error?.code === "FORBIDDEN" || res.error?.code === "NOT_FOUND";
  return (
    <Drawer open={open} onClose={close} title={tx("evidence.version.history", "Version history")} testId="evidence-history-drawer">
      {doc && <p className="small muted ev-wrap">{doc.original_filename}</p>}
      <p className="small muted">{tx("evidence.version.guard", "A record of file versions with SHA-256 fingerprints. Verifying a hash shows only whether the stored bytes are unchanged; it is not a finding about the document or the people involved.")}</p>
      {actionError && <Callout tone="error" testId="evidence-history-action-error">{actionError}</Callout>}
      {forbidden && !res.loading ? (
        <Callout tone="warn" testId="evidence-history-forbidden">{tx("evidence.version.forbidden", "You do not have access to this document's version history.")}</Callout>
      ) : res.error ? (
        <Callout tone="error" title={tx("evidence.version.loadError", "Version history could not be loaded.")} testId="evidence-history-error">
          {res.error.message} <Button variant="ghost" size="sm" onClick={res.reload}>{tx("evidence.version.retry", "Retry")}</Button>
        </Callout>
      ) : !rows ? <Skeleton lines={5} testId="evidence-history-loading" />
        : rows.length === 0 ? <p className="muted small" data-testid="evidence-history-empty">{tx("evidence.version.empty", "No versions recorded.")}</p>
        : (
          <ol className="ev-timeline" aria-label={tx("evidence.version.history", "Version history")} data-testid="evidence-history-list">
            {rows.map((v) => (
              <VersionItem key={v.id} v={v} result={results[v.id]} busy={busy}
                canVerify={can("evidence.verify")} canDownload={canView}
                onVerify={verify} onDownload={download} onCopy={copy} />
            ))}
          </ol>
        )}
    </Drawer>
  );
}
