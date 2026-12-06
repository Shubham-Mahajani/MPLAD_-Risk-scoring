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
