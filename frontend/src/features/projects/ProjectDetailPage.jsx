import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { errorMessage, useApi } from "../../shared/api";
import { ErrorNote, Money, PageHeader, Spinner, Tag, formatDate, formatDateTime, humanize } from "../../shared/ui";
import { useCan } from "../../app/MeContext";
import { statusTone } from "./statuses";
import AssignAgencyForm from "./AssignAgencyForm";
import RiskPanel from "../risk/RiskPanel";

const Fact = ({ label, children, testId }) => (
  <div className="fact" data-testid={testId}><dt>{label}</dt><dd>{children ?? <span className="muted">Not recorded</span>}</dd></div>
);

function Section({ title, count, children, testId }) {
  return (
    <section className="section" data-testid={testId}>
      <h2 className="section-title">{title}{count !== undefined && <span className="count">{count}</span>}</h2>
      {children}
    </section>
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

function Provenance({ p }) {
  const b = p.source_batch;
  return (
    <Section title="Provenance" testId="project-provenance">
      <dl className="facts">
        <Fact label="Source namespace"><span className="mono small">{p.source_namespace}</span></Fact>
        <Fact label="Source row"><span className="mono small">{p.source_row_reference || "—"}</span></Fact>
        <Fact label="Import batch">{b ? <span className="mono small">{b.id}</span> : "Created in the application"}</Fact>
        <Fact label="Workbook">{b?.original_filename}</Fact>
        <Fact label="Workbook SHA-256">{b && <span className="mono small hash">{b.file_sha256}</span>}</Fact>
        <Fact label="Confirmed">{b && formatDateTime(b.confirmed_at)}</Fact>
      </dl>
    </Section>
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
  const created = useLocation().state?.created;
  const api = useApi();
  const can = useCan();
  const [p, setP] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(() => {
    api.get(`/projects/${projectId}`).then((r) => { setP(r.data.data); setError(null); }).catch((e) => setError(errorMessage(e)));
  }, [api, projectId]);
  useEffect(load, [load]);

  if (error) return <div className="page"><Link to="/projects" className="back-link"><ArrowLeft size={14} /> Back to register</Link><ErrorNote error={error} testId="project-detail-error" /></div>;
  if (!p) return <div className="page"><Spinner /></div>;
  return (
    <div className="page" data-testid="project-detail-page">
      <Link to="/projects" className="back-link" data-testid="back-to-projects"><ArrowLeft size={14} /> Back to register</Link>
      <PageHeader kicker={<span className="mono">{p.source_project_id}</span>} title={p.title}>
        <Tag tone={statusTone(p.project_status)} testId="project-status-tag">{humanize(p.project_status)}</Tag>
        {p.is_synthetic && <Tag tone="warn" testId="project-synthetic-tag">Synthetic</Tag>}
        {p.record_status === "WITHDRAWN" && <Tag tone="muted" testId="project-withdrawn-tag">Withdrawn</Tag>}
        {p.version > 1 && <Tag tone="info" testId="project-version-tag">Version {p.version}</Tag>}
      </PageHeader>
      {created && <p className="notice ok" data-testid="recommendation-created-note">Recommendation submitted with status Recommended and recorded in the audit trail.</p>}
      {p.access_note && <p className="notice" data-testid="admin-access-note">{p.access_note} This view was recorded in the audit trail.</p>}
      <dl className="facts facts-wide" data-testid="project-facts">
        <Fact label="District">{p.district?.name || p.district_name}</Fact>
        <Fact label="Category">{p.category}</Fact>
        {"sanctioned_amount" in p && <Fact label="Sanctioned amount" testId="fact-sanctioned"><Money value={p.sanctioned_amount} /></Fact>}
        {"estimated_amount" in p && <Fact label="Estimated amount"><Money value={p.estimated_amount} /></Fact>}
        {"quantity" in p && <Fact label="Quantity">{p.quantity != null ? <span className="num">{Number(p.quantity)} {p.unit_of_measure || <em className="muted">no unit</em>}</span> : null}</Fact>}
        {"start_date" in p && <Fact label="Schedule">{p.start_date ? `${formatDate(p.start_date)} → ${formatDate(p.expected_end_date)}` : null}</Fact>}
        {"implementing_agency" in p && <Fact label="Implementing agency" testId="fact-agency">{p.implementing_agency?.name}</Fact>}
        {"payments_total" in p && <Fact label="Payments recorded" testId="fact-payments-total"><Money value={p.payments_total} /></Fact>}
      </dl>
      {p.description && <p className="description">{p.description}</p>}
      {"latest_assessment" in p && <Section title="Risk signals (review priority)" testId="project-risk-section"><RiskPanel a={p.latest_assessment} project={p} /></Section>}
      {can("project.assign_agency") && !["COMPLETED", "CANCELLED", "REJECTED"].includes(p.project_status) && <AssignAgencyForm project={p} onDone={load} />}
      {p.assignments && <Section title="Agency assignments" count={p.assignments.length}><SimpleTable columns={ASG_COLS} rows={p.assignments} empty="No agency has been assigned." testId="assignments-table" /></Section>}
      {p.payments && <Section title="Payments" count={p.payments.length}><SimpleTable columns={PAY_COLS} rows={p.payments} empty="No payments recorded." testId="payments-table" /></Section>}
      {p.progress_updates && <Section title="Reported progress" count={p.progress_updates.length}><SimpleTable columns={PROG_COLS} rows={p.progress_updates} empty="No progress reported." testId="progress-table" /></Section>}
      {p.documents && <Section title="Documents" count={p.documents.length}><SimpleTable columns={DOC_COLS} rows={p.documents} empty="No documents referenced." testId="documents-table" /></Section>}
      {"source_namespace" in p && <Provenance p={p} />}
    </div>
  );
}
