export const PROJECT_STATUSES = [
  "RECOMMENDED", "UNDER_FEASIBILITY_REVIEW", "SANCTIONED", "REJECTED", "AGENCY_ASSIGNED", "IN_PROGRESS",
  "COMPLETION_REPORTED", "UNDER_VERIFICATION", "COMPLETED", "ON_HOLD", "CANCELLED",
];

export function statusTone(s) {
  if (["COMPLETED"].includes(s)) return "ok";
  if (["REJECTED", "CANCELLED", "ON_HOLD"].includes(s)) return "muted";
  if (["IN_PROGRESS", "AGENCY_ASSIGNED", "COMPLETION_REPORTED", "UNDER_VERIFICATION"].includes(s)) return "info";
  return "neutral";
}

export const LIFECYCLE_STEPS = [
  "RECOMMENDED", "UNDER_FEASIBILITY_REVIEW", "SANCTIONED", "AGENCY_ASSIGNED",
  "IN_PROGRESS", "COMPLETION_REPORTED", "UNDER_VERIFICATION", "COMPLETED",
];

export const BRANCH_STATUSES = {
  REJECTED: "Rejected at feasibility or sanction. No further lifecycle steps apply.",
  ON_HOLD: "Paused. The project resumes from its previous status when the hold is lifted.",
  CANCELLED: "Cancelled. No further lifecycle steps apply.",
};

/** Index of the active step in LIFECYCLE_STEPS; length means all done; -1 means off the main path. */
export function lifecycleIndex(status) {
  if (status === "COMPLETED") return LIFECYCLE_STEPS.length;
  if (status === "REJECTED") return 2;
  return LIFECYCLE_STEPS.indexOf(status); // ON_HOLD / CANCELLED -> -1
}
