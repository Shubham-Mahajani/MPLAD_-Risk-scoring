import { useEffect, useRef, useState } from "react";
import { Upload } from "lucide-react";
import { errorMessage, useApi } from "../../shared/api";
import { invalidate } from "../../shared/hooks";
import { useTx } from "../../shared/tx";
import { Button, Callout, FormField, KeyValue, Modal, useToast } from "../../shared/ui";
import { ACCEPT, ALLOWED_EXT, MAX_BYTES, VersionChip, formatBytes, sha256OfFile, shortHash } from "./versionUtils";

const NOTE_MAX = 500;

function friendly(tx, err) {
  const status = err?.response?.status;
  const e = errorMessage(err);
  if (status === 404) return tx("evidence.version.err404", "This document is no longer available to you. Reload the page and try again.");
  if (status === 409) {
    if (/identical/i.test(e.message || "")) return tx("evidence.version.err409same", "This file is identical to the current version, so no new version was created.");
    return tx("evidence.version.err409", "This document cannot be changed right now (for example the case is closed, or it was changed by someone else). {detail}", { detail: e.message || "" });
  }
  if (status === 413) return tx("evidence.version.err413", "The file is larger than the 10 MB limit.");
  if (status === 415 || (status === 422 && e.code === "UNSUPPORTED_FILE_TYPE")) return tx("evidence.version.err415", "This file type is not accepted. Use PDF, PNG, JPG, XLSX, CSV or TXT.");
  if (status === 422) return tx("evidence.version.err422", "The upload was rejected: {detail}", { detail: e.message || "" });
  if (status === 403) return tx("evidence.version.err403", "You do not have permission to upload a new version.");
  return e.message || tx("evidence.version.errGeneric", "The new version could not be uploaded. Try again.");
}

export default function UploadVersionModal({ open, doc, onClose, onDone, returnFocusRef }) {
  const tx = useTx();
  const api = useApi();
  const toast = useToast();
  const [file, setFile] = useState(null);
  const [hash, setHash] = useState(null);
  const [hashing, setHashing] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [fileError, setFileError] = useState(null);
  const seq = useRef(0);

  useEffect(() => {
    if (open) { setFile(null); setHash(null); setNote(""); setError(null); setFileError(null); setBusy(false); setHashing(false); }
  }, [open, doc?.id]);

  const close = () => {
    onClose();
    const el = returnFocusRef?.current;
    if (el) setTimeout(() => { const t = el.isConnected ? el : document.querySelector('[data-testid^="evidence-new-version-"]'); t?.focus?.(); }, 450);
  };

  const pick = async (e) => {
    const f = e.target.files?.[0] || null;
    const mine = ++seq.current;
    setFile(null); setHash(null); setError(null); setFileError(null);
    if (!f) return;
    const ext = (f.name.split(".").pop() || "").toLowerCase();
    if (!ALLOWED_EXT.includes(ext)) { setFileError(tx("evidence.version.err415", "This file type is not accepted. Use PDF, PNG, JPG, XLSX, CSV or TXT.")); return; }
    if (f.size > MAX_BYTES) { setFileError(tx("evidence.version.err413", "The file is larger than the 10 MB limit.")); return; }
    if (f.size === 0) { setFileError(tx("evidence.version.errEmpty", "The selected file is empty.")); return; }
    setFile(f);
    if (doc?.sha256) {
      setHashing(true);
      try { const h = await sha256OfFile(f); if (seq.current === mine) setHash(h); } catch { /* server still dedupes */ } finally { if (seq.current === mine) setHashing(false); }
    }
  };

  const identical = Boolean(hash && doc?.sha256 && hash === doc.sha256);
  const canSubmit = Boolean(file) && !busy && !hashing && !identical && !fileError;

  const submit = async (e) => {
    e?.preventDefault();
    if (!canSubmit) return;
    const fd = new FormData();
    fd.append("file", file);
    if (note.trim()) fd.append("change_note", note.trim());
    setBusy(true); setError(null);
    try {
      const r = await api.post(`/evidence/${doc.id}/versions`, fd);
      const created = r?.data?.data;
      toast.success(tx("evidence.version.uploaded", "Version v{n} uploaded. It is now the current version.", { n: created?.version ?? (Number(doc.version) || 1) + 1 }));
      ["/evidence", "/projects", "/investigations", "/audit-events"].forEach((p) => invalidate(p));
      onDone?.(created);
      close();
    } catch (err) {
      const msg = friendly(tx, err);
      setError(msg);
      toast.error(msg);
    } finally { setBusy(false); }
  };

  if (!doc) return null;
  return (
    <Modal open={open} onClose={close} size="md" title={tx("evidence.version.upload", "Upload new version")} testId="evidence-version-modal"
      footer={(
        <>
          <Button variant="ghost" className="btn-equal" onClick={close} data-testid="evidence-version-cancel">{tx("evidence.version.cancel", "Cancel")}</Button>
          <Button className="btn-equal" icon={Upload} loading={busy} disabled={!canSubmit} onClick={submit} data-testid="evidence-version-submit">
            {busy ? tx("evidence.version.hashing", "Hashing & storing…") : tx("evidence.version.submit", "Upload version")}
          </Button>
        </>
      )}>
      <form className="ev-vform" onSubmit={submit} data-testid="evidence-version-form">
        <p className="small muted">{tx("evidence.version.intro", "This adds a new version to the document record. Earlier versions stay stored, downloadable and verifiable. It is a record of file versions, not a finding.")}</p>
        <div className="ev-vcur" data-testid="evidence-version-current">
          <div className="small muted">{tx("evidence.version.currentVersion", "Current version")}</div>
          <KeyValue items={[
            { label: tx("evidence.version.version", "Version"), value: <VersionChip version={doc.version} current /> },
            { label: tx("evidence.version.filename", "File name"), value: <span className="ev-wrap">{doc.original_filename}</span> },
            { label: tx("evidence.version.size", "Size"), value: formatBytes(doc.file_size) },
            { label: "SHA-256", value: doc.sha256 ? <span className="mono small" title={doc.sha256}>{shortHash(doc.sha256)}</span> : <span className="muted">{tx("evidence.version.noFingerprint", "No fingerprint (reference only)")}</span> },
          ]} />
        </div>
        <FormField label={tx("evidence.version.file", "New file (PDF, image, XLSX, CSV, TXT; max 10 MB)")} error={fileError} htmlFor="ev-version-file" required>
          <input id="ev-version-file" type="file" accept={ACCEPT} onChange={pick} aria-invalid={Boolean(fileError)} data-testid="evidence-version-file" />
        </FormField>
        {file && <p className="small muted" data-testid="evidence-version-picked">{file.name} · {formatBytes(file.size)}{hashing ? ` · ${tx("evidence.version.checking", "checking fingerprint…")}` : ""}</p>}
        {identical && (
          <Callout tone="warn" title={tx("evidence.version.identicalTitle", "Identical to the current version")} testId="evidence-version-identical">
            {tx("evidence.version.identicalBody", "The chosen file has the same SHA-256 as the current version, so uploading it would not change anything. Choose a different file.")}
          </Callout>
        )}
        <FormField label={tx("evidence.version.note", "Change note (optional)")} hint={tx("evidence.version.noteHint", "Why this version? Visible in the version history.")} htmlFor="ev-version-note">
          <textarea id="ev-version-note" rows={2} maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} data-testid="evidence-version-note" />
          <div className="small muted ev-counter" aria-live="polite" data-testid="evidence-version-counter">{note.length}/{NOTE_MAX}</div>
        </FormField>
        {error && <Callout tone="error" testId="evidence-version-error">{error}</Callout>}
        <button type="submit" hidden tabIndex={-1} aria-hidden="true" />
      </form>
    </Modal>
  );
}
