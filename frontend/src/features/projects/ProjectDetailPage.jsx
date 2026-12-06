import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { invalidate, useFetch } from "../../shared/hooks";
import {
  Badge, Card, ErrorNote, Money, MoneyCompact, PageHeader, RiskBadge, Skeleton, Stepper, StatusPill, Tabs, Tag, formatDate, formatDateTime, humanize,
} from "../../shared/ui";
import { useCan } from "../../app/MeContext";
import { BRANCH_STATUSES, LIFECYCLE_STEPS, lifecycleIndex } from "./statuses";
import AssignAgencyForm from "./AssignAgencyForm";
import LifecyclePanel from "./LifecyclePanel";
import PaymentForm from "./PaymentForm";
import ProgressForm from "./ProgressForm";
import RiskPanel from "../risk/RiskPanel";
import { rememberProject } from "../home/recent";
import "./projects.css";

const Fact = ({ label, children, testId }) => (
  <div className="fact" data-testid={testId}><dt>{label}</dt><dd>{children ?? <span className="muted">Not recorded</span>}</dd></div>
);

function Summary({ label, children, big, testId }) {
  return (
    <div className="proj-summary-item" data-testid={testId}>
      <dt>{label}</dt>
      <dd className={big ? "big" : ""}>{children ?? <span className="muted">Not recorded</span>}</dd>
    </div>
  );
}

function SimpleTable({ columns, rows, empty, testId }) {
  if (!rows?.length) return <p className="muted small" data-testid={`${testId}-empty`}>{empty}</p>;
  return (
    <div className="table-wrap">
      <table className="table compact" data-testid={testId}>
        <thead><tr>{columns.map((c) => <th key={c.key} className={c.right ? "right" : ""}>{c.label}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id}>{columns.map((c) => <td key={c.key} className={c.right ? "right" : ""}>{c.render ? c.render(r) : r[c.key] ?? "—"}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function Lifecycle({ status }) {
  const idx = lifecycleIndex(status);
  const branch = BRANCH_STATUSES[status];
  return (
    <Card title="Project lifecycle" className="proj-lifecycle" testId="project-lifecycle">
      <Stepper steps={LIFECYCLE_STEPS.map((s) => humanize(s))} current={idx < 0 ? 0 : idx} />
      {branch && (
        <p className="proj-branch" data-testid="lifecycle-branch">
          <Badge tone={status === "ON_HOLD" ? "warn" : "muted"}>{humanize(status)}</Badge> {branch}
        </p>
      )}
    </Card>
  );
}

function Provenance({ p }) {
  const b = p.source_batch;
  return (
    <Card title="Provenance" subtitle="Where this record came from. Sample data is labelled synthetic." testId="project-provenance">
      <dl className="facts">
        <Fact label="Source namespace"><span className="mono small">{p.source_namespace}</span></Fact>
        <Fact label="Source row"><span className="mono small">{p.source_row_reference || "—"}</span></Fact>
        <Fact label="Import batch">{b ? <span className="mono small">{b.id}</span> : "Created in the application"}</Fact>
        <Fact label="Workbook">{b?.original_filename}</Fact>
        <Fact label="Workbook SHA-256">{b && <span className="mono small hash">{b.file_sha256}</span>}</Fact>
        <Fact label="Confirmed">{b && formatDateTime(b.confirmed_at)}</Fact>
      </dl>
    </Card>
  );
}

const PAY_COLS = [
  { key: "source_payment_id", label: "Payment ID", render: (r) => <span className="mono small">{r.source_payment_id}</span> },
  { key: "payment_date", label: "Date", render: (r) => formatDate(r.payment_date) },
  { key: "payment_stage", label: "Stage" },
  { key: "contractor", label: "Contractor", render: (r) => r.contractor?.name || <span className="muted">Not linked</span> },
  { key: "amount", label: "Amount", right: true, render: (r) => <Money value={r.amount} /> },
];
const PROG_COLS = [
  { key: "source_progress_id", label: "Progress ID", render: (r) => <span className="mono small">{r.source_progress_id}</span> },
  { key: "progress_date", label: "Date", render: (r) => formatDate(r.progress_date) },
  { key: "milestone", label: "Milestone" },
  { key: "verification_status", label: "Verification", render: (r) => r.verification_status ? <Tag tone={r.verification_status === "VERIFIED" ? "ok" : "warn"}>{humanize(r.verification_status)}</Tag> : <span className="muted">Not provided</span> },
  { key: "reported_physical_progress", label: "Physical progress", right: true, render: (r) => <span className="num">{Number(r.reported_physical_progress)}%</span> },
];
const DOC_COLS = [
  { key: "source_document_id", label: "Document ID", render: (r) => <span className="mono small">{r.source_document_id}</span> },
  { key: "document_type", label: "Type" },
  { key: "original_filename", label: "File / reference" },
  { key: "is_reference_only", label: "Status", render: (r) => r.is_reference_only ? <Tag tone="warn">Reference only — file not uploaded</Tag> : <Tag tone="ok">File stored</Tag> },
];
const ASG_COLS = [
  { key: "implementing_agency_name", label: "Agency" },
  { key: "effective_from", label: "From", render: (r) => formatDate(r.effective_from) },
  { key: "effective_to", label: "To", render: (r) => formatDate(r.effective_to) },
  { key: "assignment_status", label: "Status", render: (r) => <Tag tone={r.assignment_status === "ACTIVE" ? "ok" : "muted"}>{humanize(r.assignment_status)}</Tag> },
  { key: "reason", label: "Reason" },
];

export default function ProjectDetailPage() {
  const { projectId } = useParams();
  // key: remounts on project change so tab, data and errors never leak between projects.
  return <ProjectDetail key={projectId} projectId={projectId} />;
}

function ProjectDetail({ projectId }) {
  const created = useLocation().state?.created;
  const can = useCan();
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState(searchParams.get("tab") || "overview");
  const { data: p, error } = useFetch(`/projects/${projectId}`);
  // Any lifecycle/payment/progress/assignment change affects the register, risk queue and dashboard too.
  const load = useCallback(() => { invalidate("/projects"); invalidate("/risk-queue"); invalidate("/dashboard"); }, []);
  useEffect(() => {
    if (p?.id) rememberProject({ id: p.id, title: p.title, source_id: p.source_project_id });
  }, [p?.id, p?.title, p?.source_project_id]);

  const back = <Link to="/projects" className="back-link" data-testid="back-to-projects"><ArrowLeft size={14} /> Back to register</Link>;
  if (error) return <div className="page">{back}<ErrorNote error={error} testId="project-detail-error" /></div>;
  if (!p) return <div className="page" data-testid="project-detail-loading">{back}<Skeleton lines={6} height={28} /></div>;

  const withdrawn = p.record_status === "WITHDRAWN";
  const hasRisk = "latest_assessment" in p;
  const terminal = ["COMPLETED", "CANCELLED", "REJECTED"].includes(p.project_status);
  const tabs = [
    { id: "overview", label: "Overview" },
    ...(p.payments ? [{ id: "payments", label: "Payments", count: p.payments.length }] : []),
    ...(p.progress_updates ? [{ id: "progress", label: "Progress", count: p.progress_updates.length }] : []),
    ...(p.documents ? [{ id: "documents", label: "Documents", count: p.documents.length }] : []),
    ...(hasRisk ? [{ id: "risk", label: "Risk" }] : []),
    { id: "history", label: "History & provenance" },
  ];
  const active = tabs.some((t) => t.id === tab) ? tab : "overview";

  return (
    <div className="page" data-testid="project-detail-page">
      {back}
      <PageHeader kicker={<span className="mono">{p.source_project_id}</span>} title={p.title}>
        <span className="proj-head-tags">
          <StatusPill status={p.project_status} testId="project-status-tag">{humanize(p.project_status)}</StatusPill>
          {p.is_synthetic && <Tag tone="warn" testId="project-synthetic-tag">Synthetic</Tag>}
          {withdrawn && <Tag tone="muted" testId="project-withdrawn-tag">Withdrawn</Tag>}
          {p.version > 1 && <Tag tone="info" testId="project-version-tag">Version {p.version}</Tag>}
        </span>
      </PageHeader>

      {created && <p className="notice ok" role="status" data-testid="recommendation-created-note">Recommendation submitted with status Recommended and recorded in the audit trail.</p>}
      {withdrawn && (
        <div className="proj-notice-withdrawn" role="alert" data-testid="project-withdrawn-notice">
          <strong>This record has been withdrawn.</strong> It is kept for audit only and can no longer be assigned, sanctioned or updated.
        </div>
      )}
      {p.access_note && <p className="notice" data-testid="admin-access-note">{p.access_note} This view was recorded in the audit trail.</p>}

      <dl className="proj-summary" data-testid="project-facts">
        {"sanctioned_amount" in p && <Summary label="Sanctioned amount" big testId="fact-sanctioned"><MoneyCompact value={p.sanctioned_amount} /></Summary>}
        {"estimated_amount" in p && <Summary label="Estimated amount" big><MoneyCompact value={p.estimated_amount} /></Summary>}
        {"payments_total" in p && <Summary label="Payments recorded" big testId="fact-payments-total"><MoneyCompact value={p.payments_total} /></Summary>}
        <Summary label="District">{p.district?.name || p.district_name}</Summary>
        {p.location_name && <Summary label="Location">{p.location_name}</Summary>}
        <Summary label="Category">{p.category}</Summary>
        {"start_date" in p && <Summary label="Schedule">{p.start_date ? `${formatDate(p.start_date)} → ${formatDate(p.expected_end_date)}` : null}</Summary>}
        {"quantity" in p && <Summary label="Quantity">{p.quantity != null ? <span className="num">{Number(p.quantity)} {p.unit_of_measure || <em className="muted">no unit</em>}</span> : null}</Summary>}
        {"implementing_agency" in p && <Summary label="Implementing agency" testId="fact-agency">{p.implementing_agency?.name}</Summary>}
      </dl>

      {!p.access_note && <Lifecycle status={p.project_status} />}

      <Tabs tabs={tabs} value={active} onChange={setTab} label="Project sections" testId="project-tabs" />

      <div className="proj-tabpanel" role="tabpanel" aria-labelledby={`tab-${active}`}>
        {active === "overview" && (
          <div className="proj-two-col">
            <div className="proj-tabpanel" style={{ marginTop: 0 }}>
              {p.description && <Card title="Description"><p className="description">{p.description}</p></Card>}
              {(p.feasibility_notes || p.sanction_notes) && (
                <Card title="Review notes" testId="project-review-notes">
                  <dl className="facts">
                    {p.feasibility_notes && <Fact label="Feasibility notes">{p.feasibility_notes}</Fact>}
                    {p.sanction_notes && <Fact label="Sanction notes">{p.sanction_notes}</Fact>}
                  </dl>
                </Card>
              )}
              {p.assignments && (
                <Card title="Agency assignments" subtitle={`${p.assignments.length} on record`}>
                  <SimpleTable columns={ASG_COLS} rows={p.assignments} empty="No agency has been assigned." testId="assignments-table" />
                </Card>
              )}
            </div>
            <div className="proj-tabpanel" style={{ marginTop: 0 }}>
              <Card title="At a glance" testId="project-glance">
                <dl className="facts">
                  <Fact label="Status"><StatusPill status={p.project_status}>{humanize(p.project_status)}</StatusPill></Fact>
                  {"implementing_agency" in p && <Fact label="Agency">{p.implementing_agency?.name}</Fact>}
                  {"start_date" in p && <Fact label="Planned start">{p.start_date ? formatDate(p.start_date) : null}</Fact>}
                  {"start_date" in p && <Fact label="Expected end">{p.expected_end_date ? formatDate(p.expected_end_date) : null}</Fact>}
                  {p.updated_at && <Fact label="Last updated">{formatDateTime(p.updated_at)}</Fact>}
                  {hasRisk && (
                    <Fact label="Latest risk signal" testId="glance-risk">
                      {p.latest_assessment
                        ? <><RiskBadge band={p.latest_assessment.risk_band} />{" "}
                            {p.latest_assessment.overall_risk_score != null ? <span className="num">{Number(p.latest_assessment.overall_risk_score).toFixed(1)} / 100</span> : <span className="muted small">score unavailable</span>}{" "}
                            <button type="button" className="linklike" onClick={() => setTab("risk")} data-testid="glance-risk-link">View risk tab</button></>
                        : <span className="muted">Not yet assessed</span>}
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
            <Card title="Payments" subtitle="Payments are compared with reported physical progress as a risk signal, not a finding.">
              <SimpleTable columns={PAY_COLS} rows={p.payments} empty="No payments recorded." testId="payments-table" />
            </Card>
            {!withdrawn && <PaymentForm project={p} onChanged={load} />}
          </>
        )}

        {active === "progress" && (
          <>
            <Card title="Reported progress" subtitle="Reported progress requires verification.">
              <SimpleTable columns={PROG_COLS} rows={p.progress_updates} empty="No progress reported." testId="progress-table" />
            </Card>
            {!withdrawn && <ProgressForm project={p} onChanged={load} />}
          </>
        )}

        {active === "documents" && (
          <Card title="Documents">
            <SimpleTable columns={DOC_COLS} rows={p.documents} empty="No documents referenced." testId="documents-table" />
          </Card>
        )}

        {active === "risk" && (
          <div data-testid="project-risk-section">
            <Card title="Risk signals (review priority)" subtitle="Potential anomalies that require verification. Missing data is shown as unavailable, never as zero risk.">
              <RiskPanel a={p.latest_assessment} project={p} />
            </Card>
          </div>
        )}

        {active === "history" && (
          <>
            {"source_namespace" in p ? <Provenance p={p} /> : <p className="muted small">No provenance is available for this view.</p>}
            <Card title="Record details">
              <dl className="facts">
                <Fact label="Record status">{humanize(p.record_status)}</Fact>
                <Fact label="Version">{p.version}</Fact>
                <Fact label="Recommended">{p.recommended_at && formatDateTime(p.recommended_at)}</Fact>
                <Fact label="Sanctioned">{p.sanctioned_at && formatDateTime(p.sanctioned_at)}</Fact>
                <Fact label="Created">{p.created_at && formatDateTime(p.created_at)}</Fact>
              </dl>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
