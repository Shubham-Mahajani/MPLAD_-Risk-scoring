import {
  Building2, CheckCircle2, ClipboardCheck, FileSpreadsheet, FileWarning, FolderKanban, Gauge, Hammer, ListOrdered,
  PenLine, PlayCircle, ScrollText, Settings2, ShieldAlert, ShieldCheck, UserPlus, Users, Wallet,
} from "lucide-react";

export const ROLE_SCOPE_COPY = {
  MP_OFFICE: "You can recommend works for your constituency and follow what happens to them.",
  DISTRICT_AUTHORITY: "You review, sanction and monitor works in your district.",
  IMPLEMENTING_AGENCY: "You see only the works assigned to your agency and report their progress.",
  DISTRICT_AUDITOR: "You review risk signals across the districts assigned to you.",
  PLATFORM_ADMIN: "You manage who can sign in and the scoring settings. You do not see project financials.",
};

// src.kind: "summary" -> pick(/dashboard/summary data, shared via SWR cache with TopbarWidgets);
// "users" -> pick(/admin/users rows); "config" -> active scoring config version.
const statusSummary = (status) => ({ kind: "summary", pick: (d) => d.projects_by_status?.[status] ?? null });
const bandSummary = (band) => ({
  kind: "summary",
  pick: (d) => (d.risk_bands && Object.keys(d.risk_bands).length ? (d.risk_bands[band] || 0) : null),
});
const plural = (n, one, many) => (n === 1 ? one : many);

export const ATTENTION = {
  DISTRICT_AUDITOR: [
    { key: "crit", icon: ShieldAlert, tone: "error", src: bandSummary("CRITICAL"),
      text: (n) => `${plural(n, "project has", "projects have")} a critical risk signal that requires verification`, link: "/risk-queue?band=CRITICAL", cta: "Open critical items" },
    { key: "high", icon: FileWarning, tone: "warn", src: bandSummary("HIGH"),
      text: (n) => `${plural(n, "project has", "projects have")} a high risk signal waiting for review`, link: "/risk-queue?band=HIGH", cta: "Open high-risk items" },
    { key: "thin", icon: Gauge, tone: "info", src: { kind: "summary", pick: (d) => (d.risk_bands && Object.keys(d.risk_bands).length ? (d.risk_bands.INSUFFICIENT_DATA || 0) + (d.risk_bands.NOT_ASSESSED || 0) : null) },
      text: (n) => `${plural(n, "project has", "projects have")} too little data to assess (unavailable, not low risk)`, link: "/risk-queue?band=NOT_ASSESSED", cta: "See data gaps" },
  ],
  DISTRICT_AUTHORITY: [
    { key: "rec", icon: ClipboardCheck, tone: "warn", src: statusSummary("RECOMMENDED"), text: (n) => `${plural(n, "work is", "works are")} waiting for a feasibility review`, link: "/projects?project_status=RECOMMENDED", cta: "Review recommended works" },
    { key: "feas", icon: ShieldCheck, tone: "warn", src: statusSummary("UNDER_FEASIBILITY_REVIEW"), text: (n) => `${plural(n, "work is", "works are")} waiting for a sanction decision`, link: "/projects?project_status=UNDER_FEASIBILITY_REVIEW", cta: "Decide on sanction" },
    { key: "sanc", icon: Building2, tone: "info", src: statusSummary("SANCTIONED"), text: (n) => `sanctioned ${plural(n, "work has", "works have")} no implementing agency yet`, link: "/projects?project_status=SANCTIONED", cta: "Assign an agency" },
    { key: "verif", icon: CheckCircle2, tone: "info", src: statusSummary("UNDER_VERIFICATION"), text: (n) => `${plural(n, "work is", "works are")} under verification after completion was reported`, link: "/projects?project_status=UNDER_VERIFICATION", cta: "Open verification" },
  ],
  IMPLEMENTING_AGENCY: [
    { key: "start", icon: PlayCircle, tone: "info", src: statusSummary("AGENCY_ASSIGNED"), text: (n) => `assigned ${plural(n, "work is", "works are")} waiting to be started`, link: "/projects?project_status=AGENCY_ASSIGNED", cta: "Open assigned works" },
    { key: "prog", icon: Hammer, tone: "warn", src: statusSummary("IN_PROGRESS"), text: (n) => `${plural(n, "work is", "works are")} in progress. Keep progress updates current`, link: "/projects?project_status=IN_PROGRESS", cta: "Update progress" },
    { key: "ver", icon: ClipboardCheck, tone: "info", src: statusSummary("UNDER_VERIFICATION"), text: (n) => `completed ${plural(n, "work is", "works are")} not yet verified`, link: "/projects?project_status=UNDER_VERIFICATION", cta: "Check status" },
  ],
  MP_OFFICE: [
    { key: "rec", icon: ClipboardCheck, tone: "info", src: statusSummary("RECOMMENDED"), text: (n) => `recommended ${plural(n, "work is", "works are")} waiting for district review`, link: "/projects?project_status=RECOMMENDED", cta: "View recommended works" },
    { key: "sanc", icon: ShieldCheck, tone: "ok", src: statusSummary("SANCTIONED"), text: (n) => `${plural(n, "work has", "works have")} been sanctioned`, link: "/projects?project_status=SANCTIONED", cta: "View sanctioned works" },
    { key: "prog", icon: Hammer, tone: "info", src: statusSummary("IN_PROGRESS"), text: (n) => `${plural(n, "work is", "works are")} in progress`, link: "/projects?project_status=IN_PROGRESS", cta: "Follow progress" },
  ],
  PLATFORM_ADMIN: [
    { key: "new", icon: UserPlus, tone: "warn", src: { kind: "users", pick: (rows) => rows.filter((u) => !u.role && u.is_active !== false).length },
      text: (n) => `${plural(n, "person has", "people have")} signed in but ${plural(n, "has", "have")} no role yet`, link: "/admin/users", cta: "Grant access" },
    { key: "adm", icon: Users, tone: "ok", src: { kind: "users", pick: (rows) => rows.filter((u) => u.role === "PLATFORM_ADMIN" && u.is_active !== false).length },
      text: (n) => `active Platform ${plural(n, "Administrator", "Administrators")} (at least one must always remain)`, link: "/admin/users", cta: "Review administrators", alertAtZero: true },
    { key: "cfg", icon: Settings2, tone: "info", src: { kind: "config" }, link: "/admin/users", cta: "Open users and access" },
  ],
};

export const TASKS = [
  { id: "queue", perm: ["risk.view"], icon: ListOrdered, title: "Review risk queue", does: "Work through risk signals, highest first, and note what you verified.", steps: "About 3 steps", to: "/risk-queue" },
  { id: "projects", perm: ["project.view"], icon: FolderKanban, title: "Browse projects", does: "Search and filter works in your scope and open any record.", steps: "1 step", to: "/projects" },
  { id: "upload", perm: ["ingestion.upload"], icon: FileSpreadsheet, title: "Upload a workbook", does: "Preview a project workbook, check the differences, then confirm the import.", steps: "About 4 steps", to: "/ingestion" },
  { id: "run", perm: ["risk.run"], icon: Gauge, title: "Run risk analysis", does: "Score projects against benchmarks to produce new risk signals.", steps: "About 2 steps", to: "/risk-queue" },
  { id: "recommend", perm: ["project.create_recommendation"], icon: PenLine, title: "Recommend a work", does: "Propose a new work for your constituency. The district reviews it next.", steps: "About 3 steps", to: "/projects" },
  { id: "payment", perm: ["project.record_payment"], icon: Wallet, title: "Record a payment", does: "Payments are recorded on a project. Open it in the register, then choose Record payment.", steps: "About 2 steps", to: "/projects" },
  { id: "users", perm: ["users.manage"], icon: Users, title: "Manage users", does: "Give people a role and scope, or turn access off.", steps: "About 2 steps", to: "/admin/users" },
  { id: "audit", perm: ["audit.view"], icon: ScrollText, title: "Check audit trail", does: "See who did what and when, in tamper-evident records.", steps: "1 step", to: "/audit" },
];

export const LOOP = [
  { label: "Ingest", desc: "Project workbooks are uploaded and previewed." },
  { label: "Validate", desc: "Errors and gaps are flagged before anything is saved." },
  { label: "Score", desc: "Detectors compare cost, payments, scope and contractors." },
  { label: "Review", desc: "People check each risk signal against evidence." },
  { label: "Decide", desc: "Authorities sanction, hold or act on verified findings." },
  { label: "Audit", desc: "Every action is recorded in the audit trail." },
];
export const ROLE_STEPS = {
  MP_OFFICE: { steps: [4], note: "You start the loop by recommending works; districts decide on them." },
  DISTRICT_AUTHORITY: { steps: [0, 1, 4], note: "You bring data in and make the sanction and status decisions." },
  IMPLEMENTING_AGENCY: { steps: [4], note: "Your progress updates feed the checks that follow." },
  DISTRICT_AUDITOR: { steps: [2, 3], note: "You run scoring and review each signal before anything is concluded." },
  PLATFORM_ADMIN: { steps: [5], note: "You keep access and settings safe; every change lands in the audit trail." },
};

export const CHECKLISTS = {
  MP_OFFICE: ["Read how scores work and what a risk signal means", "Recommend your first work", "Check the status of a recommended work"],
  DISTRICT_AUTHORITY: ["Open the project register and find a recommended work", "Complete a feasibility review", "Assign an implementing agency to a sanctioned work", "Look at the audit trail for your district"],
  IMPLEMENTING_AGENCY: ["Open one of your assigned works", "Post a progress update with a verifiable date", "Upload a supporting document if one is missing"],
  DISTRICT_AUDITOR: ["Open the risk queue and read one critical item", "Check which detectors fired and why", "Note any item with too little data instead of treating it as low risk", "Open the audit trail"],
  PLATFORM_ADMIN: ["Give a new user a role and scope", "Confirm at least one other active administrator exists", "Review the active scoring configuration"],
};
