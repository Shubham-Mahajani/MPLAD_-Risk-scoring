// Label maps and ordered lists mirroring backend/app/shared/enums.py and service emitters.

const toOptions = (order, labels) => order.map((value) => ({ value, label: labels[value] || value }));

export const PROJECT_STATUS_LABELS = {
  RECOMMENDED: "Recommended",
  UNDER_FEASIBILITY_REVIEW: "Under feasibility review",
  SANCTIONED: "Sanctioned",
  REJECTED: "Rejected",
  AGENCY_ASSIGNED: "Agency assigned",
  IN_PROGRESS: "In progress",
  COMPLETION_REPORTED: "Completion reported",
  UNDER_VERIFICATION: "Under verification",
  COMPLETED: "Completed",
  ON_HOLD: "On hold",
  CANCELLED: "Cancelled",
};
export const PROJECT_STATUS_ORDER = Object.keys(PROJECT_STATUS_LABELS);
export const PROJECT_STATUS_OPTIONS = toOptions(PROJECT_STATUS_ORDER, PROJECT_STATUS_LABELS);
export const TERMINAL_PROJECT_STATUSES = ["COMPLETED", "CANCELLED", "REJECTED"];

/** Visual tone per status, for badges: neutral | info | success | warning | danger */
export const PROJECT_STATUS_TONE = {
  RECOMMENDED: "neutral",
  UNDER_FEASIBILITY_REVIEW: "info",
  SANCTIONED: "info",
  REJECTED: "danger",
  AGENCY_ASSIGNED: "info",
  IN_PROGRESS: "info",
  COMPLETION_REPORTED: "warning",
  UNDER_VERIFICATION: "warning",
  COMPLETED: "success",
  ON_HOLD: "warning",
  CANCELLED: "danger",
};

/**
 * Mirrors backend PROJECT_TRANSITIONS + HOLD_OR_CANCEL (PATCH /projects/{id}/status only).
 * Feasibility, sanction and agency assignment have their own routes; ON_HOLD resumes to the
 * status held before it (see nextProjectStatuses `previous`).
 */
export const PROJECT_STATUS_TRANSITIONS = {
  AGENCY_ASSIGNED: ["IN_PROGRESS"],
  IN_PROGRESS: ["COMPLETION_REPORTED"],
  COMPLETION_REPORTED: ["UNDER_VERIFICATION"],
  UNDER_VERIFICATION: ["COMPLETED", "IN_PROGRESS"],
};
export const HOLD_OR_CANCEL = ["ON_HOLD", "CANCELLED"];

/** Same logic as backend next_statuses(); prefer a server-provided allowed list when the API returns one. */
export function nextProjectStatuses(current, previous) {
  if (!current || TERMINAL_PROJECT_STATUSES.includes(current)) return [];
  if (current === "ON_HOLD") {
    const ok = previous && !TERMINAL_PROJECT_STATUSES.includes(previous) && previous !== "ON_HOLD";
    return [...(ok ? [previous] : []), "CANCELLED"];
  }
  return [...new Set([...(PROJECT_STATUS_TRANSITIONS[current] || []), ...HOLD_OR_CANCEL])].sort();
}

export const RECORD_STATUS_LABELS = { ACTIVE: "Active", WITHDRAWN: "Withdrawn" };
export const RECORD_STATUS_ORDER = ["ACTIVE", "WITHDRAWN"];
export const RECORD_STATUS_OPTIONS = toOptions(RECORD_STATUS_ORDER, RECORD_STATUS_LABELS);

export const ROLE_LABELS = {
  MP_OFFICE: "MP Office",
  DISTRICT_AUTHORITY: "District Authority",
  IMPLEMENTING_AGENCY: "Implementing Agency",
  DISTRICT_AUDITOR: "District Auditor",
  PLATFORM_ADMIN: "Platform Administrator",
};
export const ROLE_ORDER = Object.keys(ROLE_LABELS);
export const ROLE_OPTIONS = toOptions(ROLE_ORDER, ROLE_LABELS);

export const RISK_BAND_LABELS = {
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
  CRITICAL: "Critical",
  INSUFFICIENT_DATA: "Insufficient data",
  NOT_ASSESSED: "Not assessed",
};
export const RISK_BAND_ORDER = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INSUFFICIENT_DATA", "NOT_ASSESSED"];
export const RISK_BAND_OPTIONS = toOptions(RISK_BAND_ORDER, RISK_BAND_LABELS);
/** Bands the backend stores on assessments / accepts as risk_band filter (no INSUFFICIENT_DATA band). */
export const RISK_BAND_FILTER_OPTIONS = RISK_BAND_OPTIONS.filter((o) => o.value !== "INSUFFICIENT_DATA");
export const REVIEW_PRIORITY_LABELS = {
  CRITICAL: "Review first",
  HIGH: "High review priority",
  MEDIUM: "Routine review",
  LOW: "Low review priority",
  NOT_ASSESSED: "Insufficient data - complete records before prioritising",
};

export const DETECTOR_ORDER = ["COST_OUTLIER", "PAYMENT_PROGRESS_GAP", "DUPLICATE_SCOPE", "CONTRACTOR_CONCENTRATION"];
export const DETECTORS = {
  COST_OUTLIER: {
    label: "Cost outlier",
    short: "Cost",
    description:
      "Compares the unit cost with a reference rate, same-district peers, or regional peers. A high unit cost is a risk signal that requires verification, not a finding.",
  },
  PAYMENT_PROGRESS_GAP: {
    label: "Payment vs progress gap",
    short: "Payment gap",
    description:
      "Compares the share of the sanctioned amount already paid with reported physical progress. Staged payments and reporting lag can legitimately explain a gap.",
  },
  DUPLICATE_SCOPE: {
    label: "Potential duplicate scope",
    short: "Duplicate",
    description:
      "Looks for another project in the district with similar text, nearby location, similar scope and overlapping dates. Similarity is a prompt for verification, never a finding of duplication.",
  },
  CONTRACTOR_CONCENTRATION: {
    label: "Contractor concentration",
    short: "Concentration",
    description:
      "Measures how concentrated contractor payments are in the district and category cohort (HHI). Concentration can reflect legitimate market structure.",
  },
};
export const DETECTOR_LABELS = Object.fromEntries(DETECTOR_ORDER.map((k) => [k, DETECTORS[k].label]));
export const DETECTOR_WEIGHTS_NOTE =
  "Weights come from the active scoring configuration (shown on each assessment). Detectors with no data are excluded and reduce coverage; unavailable is never treated as zero risk.";
export const CONFIDENCE_LABELS = { HIGH: "High", MEDIUM: "Medium", LOW: "Low", NONE: "None" };

/** Every audit action string emitted by backend ledger.record(...) calls. */
export const AUDIT_ACTION_LABELS = {
  USER_FIRST_SIGN_IN: "User first sign-in",
  USER_BOOTSTRAP_ADMIN: "Bootstrap administrator",
  USER_ACCESS_UPDATED: "User access updated",
  ADMIN_SUPPORT_ACCESS: "Administrator support access",
  INGESTION_PREVIEWED: "Import previewed",
  INGESTION_CONFIRMED: "Import confirmed",
  RECORD_UPDATED_BY_IMPORT: "Record updated by import",
  RECORD_WITHDRAWN_BY_IMPORT: "Record withdrawn by import",
  PROJECT_RECOMMENDED: "Project recommended",
  PROJECT_AGENCY_ASSIGNED: "Agency assigned",
  PROJECT_FEASIBILITY_REVIEWED: "Feasibility reviewed",
  PROJECT_SANCTION_DECIDED: "Sanction decided",
  PROJECT_STATUS_CHANGED: "Project status changed",
  PROJECT_PAYMENT_RECORDED: "Payment recorded",
  PROJECT_PROGRESS_REPORTED: "Progress reported",
  RISK_ASSESSMENT_RUN: "Risk assessment run",
  SCORING_CONFIG_CREATED: "Scoring configuration created",
  BENCHMARK_CREATED: "Benchmark created",
  PRICE_INDEX_CREATED: "Price index created",
};
export const AUDIT_ACTIONS = Object.keys(AUDIT_ACTION_LABELS);
export const AUDIT_ACTION_OPTIONS = toOptions(AUDIT_ACTIONS, AUDIT_ACTION_LABELS);
/** Investigation/evidence actions are emitted by another owner; unknown actions get a humanised fallback. */
export function auditActionLabel(action) {
  if (!action) return "-";
  return AUDIT_ACTION_LABELS[action] || action.toLowerCase().replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

export const SYNTHETIC_NOTICE = "Synthetic demonstration data. Risk signals support review; they are not findings.";
