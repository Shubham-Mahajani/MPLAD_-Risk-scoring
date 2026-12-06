import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { invalidate, useFetch } from "../../shared/hooks";
import {
  Badge, Card, ErrorNote, Money, MoneyCompact, PageHeader, RiskBadge, Skeleton, Stepper, StatusPill, Tabs, Tag, formatDate, formatDateTime,
} from "../../shared/ui";
import { useCan } from "../../app/MeContext";
import { useLang } from "../../app/lang";
import { labelProjectStatus, labelRecordStatus } from "../../shared/constants";
import { LIFECYCLE_STEPS, branchStatusNote, lifecycleIndex } from "./statuses";
import AssignAgencyForm from "./AssignAgencyForm";
import LifecyclePanel from "./LifecyclePanel";
import PaymentForm from "./PaymentForm";
import ProgressForm from "./ProgressForm";
import RiskPanel from "../risk/RiskPanel";
import EvidencePanel from "../evidence/EvidencePanel";
import CreateInvestigationButton from "../investigations/CreateInvestigationButton";
import { rememberProject } from "../home/recent";
import "./projects.css";

const Fact = ({ label, children, testId }) => {
  const { t } = useLang();
  return <div className="fact" data-testid={testId}><dt>{label}</dt><dd>{children ?? <span className="muted">{t("commonNotRecorded")}</span>}</dd></div>;
};

function Summary({ label, children, big, testId }) {
  const { t } = useLang();
  return (
    <div className="proj-summary-item" data-testid={testId}>
      <dt>{label}</dt>
      <dd className={big ? "big" : ""}>{children ?? <span className="muted">{t("commonNotRecorded")}</span>}</dd>
    </div>
  );
}

const cx = (...a) => a.filter(Boolean).join(" ") || undefined;

function SimpleTable({ columns, rows, empty, testId }) {
  if (!rows?.length) return <p className="muted small" data-testid={`${testId}-empty`}>{empty}</p>;
  return (
    <div className="table-wrap">
      <table className="table compact" data-testid={testId}>
        <thead><tr>{columns.map((c) => <th key={c.key} className={cx(c.right && "right", c.nowrap && "nowrap")} style={c.min ? { minWidth: c.min } : undefined}>{c.label}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id}>{columns.map((c) => <td key={c.key} className={cx(c.right && "right", c.nowrap && "nowrap", c.anywhere && "wrap-any")} style={c.min ? { minWidth: c.min } : undefined} title={c.anywhere && !c.render ? r[c.key] : undefined}>{c.render ? c.render(r) : r[c.key] ?? "—"}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function Lifecycle({ status }) {
  const { lang, t } = useLang();
  const idx = lifecycleIndex(status);
  const branch = branchStatusNote(status, lang);
  return (
    <Card title={t("projLifecycleTitle")} className="proj-lifecycle" testId="project-lifecycle">
      <Stepper steps={LIFECYCLE_STEPS.map((s) => labelProjectStatus(s, lang))} current={idx < 0 ? 0 : idx} />
      {branch && (
        <p className="proj-branch" data-testid="lifecycle-branch">
          <Badge tone={status === "ON_HOLD" ? "warn" : "muted"}>{labelProjectStatus(status, lang)}</Badge> {branch}
        </p>
      )}
    </Card>
  );
}

function Provenance({ p }) {
  const { t } = useLang();
  const b = p.source_batch;
  return (
    <Card title={t("projProvenanceTitle")} subtitle={t("projProvenanceSub")} testId="project-provenance">
      <dl className="facts">
        <Fact label={t("projSourceNamespace")}><span className="mono small">{p.source_namespace}</span></Fact>
        <Fact label={t("projSourceRow")}><span className="mono small">{p.source_row_reference || "—"}</span></Fact>
        <Fact label={t("projImportBatch")}>{b ? <span className="mono small">{b.id}</span> : t("projCreatedInApp")}</Fact>
        <Fact label={t("projWorkbook")}>{b?.original_filename}</Fact>
        <Fact label={t("projWorkbookSha")}>{b && <span className="mono small hash">{b.file_sha256}</span>}</Fact>
        <Fact label={t("projConfirmed")}>{b && formatDateTime(b.confirmed_at)}</Fact>
      </dl>
    </Card>
  );
}

export default function ProjectDetailPage() {
  const { projectId } = useParams();
  // key: remounts on project change so tab, data and errors never leak between projects.
  return <ProjectDetail key={projectId} projectId={projectId} />;
}

function ProjectDetail({ projectId }) {
  const created = useLocation().state?.created;
  const can = useCan();
  const { lang, t } = useLang();
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState(searchParams.get("tab") || "overview");
  const { data: p, error } = useFetch(`/projects/${projectId}`);
  const canViewInv = can("investigation.view");
  const linkedInv = useFetch("/investigations", { project_id: projectId, page_size: 10 }, { enabled: canViewInv });
  // Any lifecycle/payment/progress/assignment change affects the register, risk queue and dashboard too.
  const load = useCallback(() => { invalidate("/projects"); invalidate("/risk-queue"); invalidate("/dashboard"); }, []);
  useEffect(() => {
    if (p?.id) rememberProject({ id: p.id, title: p.title, source_id: p.source_project_id });
  }, [p?.id, p?.title, p?.source_project_id]);

  const payCols = useMemo(() => [
    { key: "source_payment_id", label: t("projColPayId"), nowrap: true, render: (r) => <span className="mono small">{r.source_payment_id}</span> },
    { key: "payment_date", label: t("projColDate"), nowrap: true, render: (r) => formatDate(r.payment_date) },
    { key: "payment_stage", label: t("projColStage"), min: 110 },
    { key: "contractor", label: t("projColContractor"), min: 160, render: (r) => r.contractor?.name || <span className="muted">{t("projNotLinked")}</span> },
    { key: "amount", label: t("projColAmount"), right: true, nowrap: true, render: (r) => <Money value={r.amount} /> },
  ], [t]);

  const progCols = useMemo(() => [
    { key: "source_progress_id", label: t("projColProgId"), nowrap: true, render: (r) => <span className="mono small">{r.source_progress_id}</span> },
    { key: "progress_date", label: t("projColDate"), nowrap: true, render: (r) => formatDate(r.progress_date) },
    { key: "milestone", label: t("projColMilestone"), min: 110 },
    {
      key: "verification_status", label: t("projColVerification"), nowrap: true,
      render: (r) => {
        if (!r.verification_status) return <span className="muted">{t("projNotProvided")}</span>;
        const k = `pill${String(r.verification_status).toUpperCase()}`;
        return <Tag tone={r.verification_status === "VERIFIED" ? "ok" : "warn"}>{t(k) !== k ? t(k) : r.verification_status}</Tag>;
      },
    },
    { key: "reported_physical_progress", label: t("projColPhysProgress"), right: true, nowrap: true, render: (r) => <span className="num">{Number(r.reported_physical_progress)}%</span> },
  ], [t]);

  const docCols = useMemo(() => [
    { key: "source_document_id", label: t("projColDocId"), nowrap: true, render: (r) => <span className="mono small">{r.source_document_id}</span> },
    { key: "document_type", label: t("projColType"), min: 110 },
    { key: "original_filename", label: t("projColFileRef"), min: 160, anywhere: true },
    { key: "is_reference_only", label: t("projColStatus"), nowrap: true, render: (r) => r.is_reference_only ? <Tag tone="warn">{t("projRefOnlyTag")}</Tag> : <Tag tone="ok">{t("projFileStoredTag")}</Tag> },
  ], [t]);

  const asgCols = useMemo(() => [
    { key: "implementing_agency_name", label: t("projColAgencyShort"), min: 110 },
    { key: "effective_from", label: t("projColFrom"), nowrap: true, render: (r) => formatDate(r.effective_from) },
    { key: "effective_to", label: t("projColTo"), nowrap: true, render: (r) => formatDate(r.effective_to) },
    {
      key: "assignment_status", label: t("projColStatus"), nowrap: true,
      render: (r) => {
        const k = `pill${String(r.assignment_status || "").toUpperCase()}`;
        return <Tag tone={r.assignment_status === "ACTIVE" ? "ok" : "muted"}>{t(k) !== k ? t(k) : r.assignment_status}</Tag>;
      },
    },
    { key: "reason", label: t("projColReason"), min: 90 },
  ], [t]);

  const back = <Link to="/projects" className="back-link" data-testid="back-to-projects"><ArrowLeft size={14} /> {t("projBackToRegister")}</Link>;
  if (error) return <div className="page">{back}<ErrorNote error={error} testId="project-detail-error" /></div>;
  if (!p) return <div className="page" data-testid="project-detail-loading">{back}<Skeleton lines={6} height={28} /></div>;

  const withdrawn = p.record_status === "WITHDRAWN";
  const hasRisk = "latest_assessment" in p;
  const terminal = ["COMPLETED", "CANCELLED", "REJECTED"].includes(p.project_status);
  const tabs = [
    { id: "overview", label: t("projTabOverview") },
    ...(p.payments ? [{ id: "payments", label: t("projTabPayments"), count: p.payments.length }] : []),
    ...(p.progress_updates ? [{ id: "progress", label: t("projTabProgress"), count: p.progress_updates.length }] : []),
    ...(p.documents ? [{ id: "documents", label: t("projTabDocuments"), count: p.documents.length }] : []),
    ...(hasRisk ? [{ id: "risk", label: t("projTabRisk") }] : []),
    { id: "history", label: t("projTabHistory") },
  ];
  const active = tabs.some((tb) => tb.id === tab) ? tab : "overview";

  return (
    <div className="page" data-testid="project-detail-page">
      {back}
      <PageHeader kicker={<span className="mono">{p.source_project_id}</span>} title={p.title}>
        <span className="proj-head-tags">
          <StatusPill status={p.project_status} testId="project-status-tag">{labelProjectStatus(p.project_status, lang)}</StatusPill>
          {p.is_synthetic && <Tag tone="warn" testId="project-synthetic-tag">{t("projTagSynthetic")}</Tag>}
          {withdrawn && <Tag tone="muted" testId="project-withdrawn-tag">{t("projTagWithdrawn")}</Tag>}
          {p.version > 1 && <Tag tone="info" testId="project-version-tag">{t("projTagVersion", { v: p.version })}</Tag>}
        </span>
      </PageHeader>

      {created && <p className="notice ok" role="status" data-testid="recommendation-created-note">{t("projCreatedNotice")}</p>}
      {withdrawn && (
        <div className="proj-notice-withdrawn" role="alert" data-testid="project-withdrawn-notice">
          <strong>{t("projWithdrawnLead")}</strong> {t("projWithdrawnBody")}
        </div>
      )}
      {p.access_note && <p className="notice" data-testid="admin-access-note">{p.access_note}{t("projAdminNoteSuffix")}</p>}

      <dl className="proj-summary fit-grid" data-testid="project-facts">
        {"sanctioned_amount" in p && <Summary label={t("projFactSanctioned")} big testId="fact-sanctioned"><MoneyCompact value={p.sanctioned_amount} /></Summary>}
        {"estimated_amount" in p && <Summary label={t("projFactEstimated")} big><MoneyCompact value={p.estimated_amount} /></Summary>}
        {"payments_total" in p && <Summary label={t("projFactPaymentsRecorded")} big testId="fact-payments-total"><MoneyCompact value={p.payments_total} /></Summary>}
        <Summary label={t("projColDistrict")}>{p.district?.name || p.district_name}</Summary>
        {p.location_name && <Summary label={t("projFactLocation")}>{p.location_name}</Summary>}
        <Summary label={t("projColCategory")}>{p.category}</Summary>
        {"start_date" in p && <Summary label={t("projFactSchedule")}>{p.start_date ? `${formatDate(p.start_date)} → ${formatDate(p.expected_end_date)}` : null}</Summary>}
        {"quantity" in p && <Summary label={t("projFactQuantity")}>{p.quantity != null ? <span className="num">{Number(p.quantity)} {p.unit_of_measure || <em className="muted">{t("projNoUnit")}</em>}</span> : null}</Summary>}
        {"implementing_agency" in p && <Summary label={t("projColAgency")} testId="fact-agency">{p.implementing_agency?.name}</Summary>}
      </dl>

      {!p.access_note && <Lifecycle status={p.project_status} />}

      <Tabs tabs={tabs} value={active} onChange={setTab} label={t("projSectionsAria")} testId="project-tabs" />

      <div className="proj-tabpanel" role="tabpanel" id={`tabpanel-${active}`} tabIndex={0} aria-labelledby={`tab-${active}`}>
        {active === "overview" && (
          <div className="proj-two-col">
            <div className="proj-tabpanel" style={{ marginTop: 0 }}>
              {p.description && <Card title={t("projDescription")}><p className="description">{p.description}</p></Card>}
              {(p.feasibility_notes || p.sanction_notes) && (
                <Card title={t("projReviewNotes")} testId="project-review-notes">
                  <dl className="facts">
                    {p.feasibility_notes && <Fact label={t("projFeasibilityNotes")}>{p.feasibility_notes}</Fact>}
                    {p.sanction_notes && <Fact label={t("projSanctionNotes")}>{p.sanction_notes}</Fact>}
                  </dl>
                </Card>
              )}
              {p.assignments && (
                <Card title={t("projAssignmentsTitle")} subtitle={t("projOnRecord", { n: p.assignments.length })}>
                  <SimpleTable columns={asgCols} rows={p.assignments} empty={t("projNoAgencyAssigned")} testId="assignments-table" />
                </Card>
              )}
            </div>
            <div className="proj-tabpanel proj-rail" style={{ marginTop: 0 }}>
              <Card title={t("projAtAGlance")} testId="project-glance">
                <dl className="facts">
                  <Fact label={t("projColStatus")}><StatusPill status={p.project_status}>{labelProjectStatus(p.project_status, lang)}</StatusPill></Fact>
                  {"implementing_agency" in p && <Fact label={t("projColAgencyShort")}>{p.implementing_agency?.name}</Fact>}
                  {"start_date" in p && <Fact label={t("projPlannedStart")}>{p.start_date ? formatDate(p.start_date) : null}</Fact>}
                  {"start_date" in p && <Fact label={t("projExpectedEnd")}>{p.expected_end_date ? formatDate(p.expected_end_date) : null}</Fact>}
                  {p.updated_at && <Fact label={t("projLastUpdated")}>{formatDateTime(p.updated_at)}</Fact>}
                  {hasRisk && (
                    <Fact label={t("projLatestRiskSignal")} testId="glance-risk">
                      {p.latest_assessment
                        ? <><RiskBadge band={p.latest_assessment.risk_band} />{" "}
                            {p.latest_assessment.overall_risk_score != null ? <span className="num">{t("projScoreOutOf100", { score: Number(p.latest_assessment.overall_risk_score).toFixed(1) })}</span> : <span className="muted small">{t("projScoreUnavailable")}</span>}{" "}
                            <button type="button" className="linklike" onClick={() => setTab("risk")} data-testid="glance-risk-link">{t("projViewRiskTab")}</button></>
                        : <span className="muted">{t("projNotYetAssessed")}</span>}
                    </Fact>
                  )}
                </dl>
              </Card>
              {!withdrawn && <LifecyclePanel project={p} onChanged={load} />}
              {!withdrawn && !terminal && can("project.assign_agency") && <AssignAgencyForm project={p} onDone={load} />}
            </div>
          </div>
        )}

        {active === "payments" && (
          <>
            <Card title={t("projTabPayments")} subtitle={t("projPaymentsSub")}>
              <SimpleTable columns={payCols} rows={p.payments} empty={t("projNoPayments")} testId="payments-table" />
            </Card>
            {!withdrawn && <PaymentForm project={p} onChanged={load} />}
          </>
        )}

        {active === "progress" && (
          <>
            <Card title={t("projReportedProgressTitle")} subtitle={t("projReportedProgressSub")}>
              <SimpleTable columns={progCols} rows={p.progress_updates} empty={t("projNoProgress")} testId="progress-table" />
            </Card>
            {!withdrawn && <ProgressForm project={p} onChanged={load} />}
          </>
        )}

        {active === "documents" && (
          can("evidence.view")
            ? (
              <Card title={t("projTabDocuments")} testId="project-evidence-card">
                <EvidencePanel projectId={p.id} onChange={() => invalidate(`/projects/${p.id}`)} />
              </Card>
            )
            : (
              <Card title={t("projTabDocuments")}>
                <SimpleTable columns={docCols} rows={p.documents} empty={t("projNoDocuments")} testId="documents-table" />
              </Card>
            )
        )}

        {active === "risk" && (
          <div data-testid="project-risk-section">
            {(can("investigation.create") || (canViewInv && linkedInv.data?.length > 0)) && (
              <div className="btn-row" style={{ marginBottom: 12, alignItems: "center", flexWrap: "wrap" }} data-testid="project-investigations">
                {can("investigation.create") && !withdrawn && (
                  <CreateInvestigationButton projectId={p.id} assessmentId={p.latest_assessment?.id} onCreated={() => { invalidate("/investigations"); invalidate("/dashboard"); }} />
                )}
                {canViewInv && linkedInv.data?.length > 0 && (
                  <span className="small" data-testid="linked-investigations">
                    <strong>{t("investigations")}:</strong>{" "}
                    {linkedInv.data.map((inv, i) => (
                      <span key={inv.id}>{i > 0 && ", "}<Link to={`/investigations/${inv.id}`} data-testid={`linked-investigation-${inv.id}`}>{inv.title}</Link></span>
                    ))}
                  </span>
                )}
              </div>
            )}
            <Card title={t("projRiskSectionTitle")} subtitle={t("projRiskSectionSub")}>
              <RiskPanel a={p.latest_assessment} project={p} />
            </Card>
          </div>
        )}

        {active === "history" && (
          <>
            {"source_namespace" in p ? <Provenance p={p} /> : <p className="muted small">{t("projNoProvenance")}</p>}
            <Card title={t("projRecordDetails")}>
              <dl className="facts">
                <Fact label={t("projRecordStatus")}>{labelRecordStatus(p.record_status, lang)}</Fact>
                <Fact label={t("projVersionLabel")}>{p.version}</Fact>
                <Fact label={t("projRecommendedLabel")}>{p.recommended_at && formatDateTime(p.recommended_at)}</Fact>
                <Fact label={t("projSanctionedAtLabel")}>{p.sanctioned_at && formatDateTime(p.sanctioned_at)}</Fact>
                <Fact label={t("projCreatedAtLabel")}>{p.created_at && formatDateTime(p.created_at)}</Fact>
              </dl>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
