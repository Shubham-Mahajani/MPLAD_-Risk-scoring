import { useState, useRef } from "react";
import { ShieldCheck } from "lucide-react";
import { useFetch } from "../../shared/hooks";
import { Card, ErrorNote, Skeleton, Tag, formatDate, formatDateTime } from "../../shared/ui";
import { useCan, useMe } from "../../app/MeContext";
import { useTx } from "../../shared/tx";
import { VERIFICATION_LABELS, verificationTone } from "./statuses";
import VerifyProgressDialog from "./VerifyProgressDialog";
import "./progress.css";

const pct = (v) => (v == null || v === "" ? null : `${Number(v)}%`);
export const statusLabel = (tx, s) => { const [k, f] = VERIFICATION_LABELS[s] || VERIFICATION_LABELS.UNVERIFIED; return tx(k, f); };

export function EvidenceLink({ r, tx }) {
  const ev = r.evidence;
  const id = ev?.id || r.evidence_id;
  if (!id) return <span className="muted">{tx("verify.noEvidence", "No evidence linked")}</span>;
  return <span className="mono small" title={id}>{ev?.original_filename || tx("verify.evidenceLinked", "Evidence document linked")}{ev?.version ? ` (v${ev.version})` : ""}</span>;
}

/** Project Progress tab: reported updates with their verification decisions. */
export default function ProgressUpdatesList({ project, onChanged }) {
  const tx = useTx();
  const can = useCan();
  const { me } = useMe() || {};
  const { data, error, loading } = useFetch(`/projects/${project.id}/progress-updates`, {});
  const [target, setTarget] = useState(null);
  const triggerRef = useRef(null);
  const canVerify = can("project.verify_progress");
  const canReport = can("project.update_progress");
  const closed = ["COMPLETED", "CANCELLED", "REJECTED"].includes(project.project_status) || project.record_status !== "ACTIVE";
  const title = tx("verify.list.title", "Reported progress and verification");

  if (error) return <Card title={title}><ErrorNote error={error} testId="progress-updates-error" /></Card>;
  if (loading || !data) return <Card title={title}><Skeleton lines={3} height={28} /></Card>;

  const rows = [...data];
  const decided = rows.filter((r) => r.verification_status && r.verification_status !== "UNVERIFIED" && r.verified_at)
    .sort((a, b) => String(b.verified_at).localeCompare(String(a.verified_at)));
  const latest = rows[0];
  const latestRejected = canReport && latest?.verification_status === "REJECTED" ? latest : null;

  return (
    <>
      <Card title={title}
        subtitle={tx("verify.list.sub", "Agencies report physical progress; an authorised District Authority officer reviews each report. Verification is a human review of a report, not a finding about people.")} testId="progress-updates-card">
        {latestRejected && (
          <p className="notice warn pv-reject-banner" role="status" data-testid="progress-rejected-banner">
            <strong>{tx("verify.rejectedBanner", "Your latest report was rejected.")}</strong>{" "}
            {latestRejected.verification_note} {tx("verify.resubmitHint", "Review the reason and submit a corrected progress update using the form below.")}
          </p>
        )}
        {!rows.length ? <p className="muted small" data-testid="progress-updates-empty">{tx("verify.list.empty", "No progress has been reported for this project yet.")}</p> : (
          <ul className="pv-list" data-testid="progress-updates-list">
            {rows.map((r) => {
              const st = r.verification_status || "UNVERIFIED";
              const own = Boolean(me?.id && r.reported_by_user_id === me.id);
              const showAct = canVerify && st === "UNVERIFIED" && !own && !closed;
              const corrected = st === "VERIFIED" && r.verified_physical_progress != null && Number(r.verified_physical_progress) !== Number(r.reported_physical_progress);
              return (
                <li key={r.id} className="pv-row" data-testid={`progress-row-${r.id}`}>
                  <div className="pv-row-head">
                    <div className="pv-row-title">
                      <span className="pv-date">{formatDate(r.progress_date)}</span>
                      <Tag tone={verificationTone(st)} testId={`progress-status-${r.id}`}>{statusLabel(tx, st)}</Tag>
                      {r.milestone && <span className="pv-milestone">{r.milestone}</span>}
                    </div>
                    {showAct && (
                      <div className="pv-actions">
                        <button type="button" className="btn btn-primary btn-sm" data-testid={`progress-verify-btn-${r.id}`}
                          onClick={(e) => { triggerRef.current = e.currentTarget; setTarget(r); }}><ShieldCheck size={14} aria-hidden="true" /> {tx("verify.action", "Verify / Reject")}</button>
                      </div>
                    )}
                  </div>
                  <dl className="pv-figures">
                    <div><dt>{tx("verify.reported", "Reported")}</dt><dd className="num">{pct(r.reported_physical_progress) ?? "—"}</dd></div>
                    {st === "VERIFIED" && <div><dt>{tx("verify.verifiedValue", "Verified")}</dt><dd className="num">{pct(r.verified_physical_progress ?? r.reported_physical_progress)}</dd></div>}
                    <div><dt>{tx("verify.evidence", "Evidence")}</dt><dd><EvidenceLink r={r} tx={tx} /></dd></div>
                  </dl>
                  {corrected && <p className="pv-corrected">{tx("verify.corrected", "Corrected from {from}% to {to}%", { from: Number(r.reported_physical_progress), to: Number(r.verified_physical_progress) })}</p>}
                  {st !== "UNVERIFIED" && (
                    <>
                      <p className="pv-meta">{st === "REJECTED" ? tx("verify.rejectedBy", "Rejected by {who}", { who: r.verified_by?.display_name || "—" }) : tx("verify.verifiedBy", "Verified by {who}", { who: r.verified_by?.display_name || "—" })} · {formatDateTime(r.verified_at)}</p>
                      {r.verification_note && <p className={`pv-note ${st === "REJECTED" ? "rejected" : ""}`}>{r.verification_note}</p>}
                    </>
                  )}
                  {st === "UNVERIFIED" && <p className="pv-hint">{canVerify && own ? tx("verify.ownReport", "You submitted this report, so another officer must review it.") : tx("verify.awaiting", "Awaiting review. It is not yet used as verified progress in the risk analysis.")}</p>}
                  {st === "REJECTED" && canReport && <p className="pv-hint">{tx("verify.resubmitShort", "You can submit a new progress update to replace this report.")}</p>}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {decided.length > 0 && (
        <Card title={tx("verify.timeline.title", "Decision timeline")} testId="progress-timeline-card">
          <ol className="pv-timeline" data-testid="progress-timeline">
            {decided.map((r) => (
              <li key={r.id} className={`pv-tl-item tone-${verificationTone(r.verification_status)}`}>
                <strong>{r.verification_status === "REJECTED" ? tx("verify.tl.rejected", "Rejected {pct}", { pct: pct(r.reported_physical_progress) }) : tx("verify.tl.verified", "Verified at {pct}", { pct: pct(r.verified_physical_progress ?? r.reported_physical_progress) })}</strong>
                <span>{r.verified_by?.display_name || "—"} · {formatDateTime(r.verified_at)}</span>
              </li>
            ))}
          </ol>
        </Card>
      )}

      {target && (
        <VerifyProgressDialog open project={project} update={target}
          onClose={() => setTarget(null)}
          onDone={() => { onChanged?.(); }} />
      )}
    </>
  );
}
