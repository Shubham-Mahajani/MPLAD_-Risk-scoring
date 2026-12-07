import { useState } from "react";
import { Badge, RiskBadge, formatDateTime, humanize } from "../../shared/ui";
import { formatINRFull } from "../../shared/format";
import { getLang, tr, useLang } from "../../app/lang";
import { labelReviewPriority } from "../../shared/constants";
import DetectorCard, { BAND_TONE, ScoreBar, detectorLabel } from "./DetectorCard";
import RiskHistory from "./RiskHistory";
import ScoreBreakdown from "./ScoreBreakdown";
import CoveragePips from "./CoveragePips";
import PrintBrief from "./PrintBrief";
import "./panel.css";

// Re-exported for RiskQueuePage and other consumers.
export { BAND_TONE, DetectorCard, ScoreBar, detectorLabel };

const pct100 = (v) => Math.round(Number(v) * 100);

function SnapshotHash({ hash }) {
  const { t } = useLang();
  const [copied, setCopied] = useState(false);
  if (!hash) return null;
  const copy = async () => {
    try { await navigator.clipboard.writeText(hash); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* clipboard unavailable */ }
  };
  return (
    <span className="rp-hash" data-testid="snapshot-hash">
      <span className="mono small muted" title={hash}>SHA-256 {hash.slice(0, 12)}…{hash.slice(-6)}</span>
      <button type="button" className="btn btn-ghost btn-sm" onClick={copy} aria-label={t("rpCopyAria")} data-testid="copy-snapshot-hash">{copied ? t("rpCopied") : t("rpCopy")}</button>
      <span className="sr-only" aria-live="polite">{copied ? t("rpCopiedSr") : ""}</span>
    </span>
  );
}

export function AssessmentSummary({ a }) {
  const { lang, t } = useLang();
  const minCov = a.scoring_config?.min_coverage;
  const coverage = Number(a.coverage_score);
  const hasScore = a.overall_risk_score !== null && a.overall_risk_score !== undefined;
  const partial = hasScore && minCov != null && coverage < Number(minCov);
  return (
    <div className="rp-head assessment-summary" data-testid="assessment-summary">
      <div>
        <p className="kicker">{t("rpPriorityScore")}</p>
        <div className="rp-score num" data-testid="assessment-score">{hasScore ? a.overall_risk_score : "—"}<span className="muted small"> / 100</span></div>
        {partial && <div className="small" data-testid="assessment-partial"><Badge tone="warn">{t("riskPartialScore")}</Badge></div>}
        {!hasScore && <div className="small muted" data-testid="assessment-no-score">{t("rpNoScore")}</div>}
        <div style={{ marginTop: "var(--sp-2)" }}>
          <RiskBadge band={a.risk_band} testId="assessment-band" />
          <div className="small">{labelReviewPriority(a.risk_band, lang) || a.review_priority}</div>
        </div>
      </div>
      <div className="rp-cov">
        <p className="kicker">{t("rpCovCompleteness")}</p>
        <div data-testid="assessment-coverage" className="sr-only">{pct100(coverage)}%</div>
        <div data-testid="assessment-completeness" className="sr-only">{pct100(a.data_completeness?.score ?? 0)}%</div>
        <CoveragePips detectors={a.detectors} coverage={coverage} completeness={a.data_completeness?.score ?? 0} minCoverage={minCov} partial={partial} />
      </div>
    </div>
  );
}

/** One plain-language sentence: this project vs its peers. Templated from the detector payloads; explicit when data is missing. */
export function peerSummary(a, lang = getLang()) {
  const dets = a?.detectors || [];
  const cost = dets.find((d) => d.detector_type === "COST_OUTLIER");
  const pay = dets.find((d) => d.detector_type === "PAYMENT_PROGRESS_GAP");
  let c;
  const m = cost?.raw_metric || {};
  if (!cost || !cost.available) c = tr("rpPeerCostUnavailableCov", null, lang);
  else if (m.peer_median > 0 && m.unit_cost > 0) {
    const r = m.unit_cost / m.peer_median;
    c = tr("rpPeerCostMedian", { r: r.toFixed(1), scope: tr(m.tier === 3 ? "rpPeerState" : "rpPeerDistrict", null, lang) }, lang);
  } else if (m.ratio > 0) c = tr("rpPeerCostBenchmark", { r: Number(m.ratio).toFixed(1) }, lang);
  else c = tr("rpPeerCostUnavailable", null, lang);
  let p;
  const pm = pay?.raw_metric || {};
  if (!pay || !pay.available) p = tr("rpPeerPayUnavailable", null, lang);
  else {
    const pts = Math.round(Number(pm.gap) * 100);
    const basis = tr(pay.calculation_metadata?.progress_used === "VERIFIED" ? "rpPeerPayBasisVerified" : "rpPeerPayBasisReported", null, lang);
    p = pts > 10 ? tr("rpPeerPayAhead", { pts, basis }, lang) : tr("rpPeerPayInLine", { basis }, lang);
  }
  return `${c}; ${p}.`;
}

function Meta({ a }) {
  const { t } = useLang();
  return (
    <div className="rp-meta small">
      <span>{t("rpMetaConfig")} <span className="mono">{a.scoring_config_version}</span></span>
      <span>{t("rpMetaRun")} <span className="mono">#{a.assessment_version}</span></span>
      <span>{t("rpMetaAssessed")} {formatDateTime(a.assessed_at)}</span>
      <SnapshotHash hash={a.input_snapshot_hash} />
    </div>
  );
}

function Facts({ project }) {
  const { t } = useLang();
  const sanc = Number(project.sanctioned_amount), qty = Number(project.quantity);
  const unit = project.sanctioned_amount != null && Number.isFinite(sanc) && Number.isFinite(qty) && qty > 0 ? sanc / qty : null;
  const paid = project.payments ? project.payments.filter((p) => p.record_status !== "WITHDRAWN").reduce((s, p) => s + (Number(p.amount) || 0), 0) : null;
  const prog = project.progress_updates?.length ? project.progress_updates[project.progress_updates.length - 1] : null;
  const verKey = prog?.verification_status ? `pill${String(prog.verification_status).toUpperCase()}` : null;
  const VER_FB = { UNVERIFIED: "unverified", VERIFIED: "verified", REJECTED: "rejected" };
  const verLabel = verKey && t(verKey) !== verKey ? t(verKey) : (VER_FB[String(prog?.verification_status || "").toUpperCase()] || String(prog?.verification_status || "").toLowerCase());
  const items = [
    [t("projFactSanctioned"), project.sanctioned_amount != null ? formatINRFull(project.sanctioned_amount) : t("commonNotAvailable")],
    [t("projFactQuantity"), project.quantity ? `${project.quantity} ${project.unit_of_measure || ""}` : t("commonNotAvailable")],
    [t("rpFactUnitDerived"), unit != null ? formatINRFull(unit) : t("commonNotAvailable")],
    [t("projFactPaymentsRecorded"), paid == null ? t("commonNotAvailable") : formatINRFull(paid)],
    [t("rpFactLatestProg"), prog ? `${Number(prog.reported_physical_progress)}% (${verLabel})` : t("rpNotReported")],
  ];
  return (
    <section className="rp-facts" data-testid="risk-facts" aria-label={t("rpFactsAria")}>
      <p className="kicker">{t("rpFactsHeading")}</p>
      <dl className="rp-facts-grid">
        {items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="num">{v}</dd></div>)}
      </dl>
    </section>
  );
}

export default function RiskPanel({ a, project }) {
  const { lang, t } = useLang();
  const [showHistory, setShowHistory] = useState(false);
  if (!a) return <p className="muted small" data-testid="risk-panel-empty">{t("rpNoAssessment")}</p>;
  const weights = a.scoring_config?.weights || {};
  const signals = a.triggered_signals || [];
  const limitations = a.limitations || [];
  const missing = a.data_completeness?.missing || [];
  const projectId = project?.id || a.project_id;
  return (
    <div className="panel" data-testid="risk-panel">
      <div className="rp-toolbar">
        <p className="rp-peers" data-testid="peer-summary"><span className="kicker">{t("rpVsPeers")}</span>{peerSummary(a, lang)}</p>
        <PrintBrief a={a} project={project} />
      </div>
      <p className="notice">{t("rpNotice")}</p>
      {project?.record_status === "WITHDRAWN" && <div className="error-note" data-testid="historical-assessment-note">{t("rpHistoricalNote")}</div>}
      {project && project.record_status !== "WITHDRAWN" && new Date(project.updated_at) > new Date(a.assessed_at) && <p className="notice" data-testid="stale-assessment-note">{t("rpStaleNote", { ver: a.scoring_config_version })}</p>}
      {project && <Facts project={project} />}
      <Meta a={a} />
      <AssessmentSummary a={a} />
      {a.status === "INSUFFICIENT_DATA" && <div className="error-note" data-testid="insufficient-data-note">{t("rpInsufficientNote")}</div>}
      <ScoreBreakdown a={a} />
      {signals.length > 0 ? (
        <div data-testid="triggered-signals">
          <p className="kicker">{t("rpTriggeredHeading")}</p>
          <div className="rp-signals">{signals.map((s, i) => <Badge key={`${i}-${s}`} tone="warn">{detectorLabel(s, lang)}</Badge>)}</div>
        </div>
      ) : <p className="small muted" data-testid="no-triggered-signals">{t("rpNoTriggered")}</p>}
      <p className="kicker">{t("rpCheckByCheck")}</p>
      <div className="detector-grid">{(a.detectors || []).map((d) => <DetectorCard key={d.detector_type} d={d} weight={weights[d.detector_type]} />)}</div>
      {limitations.length > 0 && (
        <div data-testid="limitations">
          <p className="kicker">{t("rpLimitations")}</p>
          <ul className="rp-list small">{limitations.map((l, i) => <li key={`${i}-${l}`}>{l}</li>)}</ul>
        </div>
      )}
      {missing.length > 0 && <p className="small muted" data-testid="completeness-missing">{t("rpMissingData")} {missing.map(humanize).join(", ")}.</p>}
      <details className="rp-disclose" data-testid="does-not-show">
        <summary>{t("rpDoesNotShowTitle")}</summary>
        <ul className="rp-list small">
          <li>{t("rpDoesNotShow1")}</li>
          <li>{t("rpDoesNotShow2")}</li>
          <li>{t("rpDoesNotShow3")}</li>
          <li>{t("rpDoesNotShow4")}</li>
        </ul>
      </details>
      {projectId && (
        <div>
          <button type="button" className="btn btn-ghost btn-sm" aria-expanded={showHistory} onClick={() => setShowHistory((s) => !s)} data-testid="toggle-risk-history">
            {showHistory ? t("rpHideHistory") : t("rpShowHistory")}
          </button>
          {showHistory && <RiskHistory projectId={projectId} />}
        </div>
      )}
    </div>
  );
}
