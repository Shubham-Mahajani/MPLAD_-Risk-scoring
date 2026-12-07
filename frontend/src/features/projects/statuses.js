import { getLang } from "../../app/lang";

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

export const BRANCH_STATUSES_HI = {
  REJECTED: "व्यवहार्यता या स्वीकृति स्तर पर अस्वीकृत। आगे कोई जीवन-चक्र चरण लागू नहीं होता।",
  ON_HOLD: "रोका गया है। रोक हटने पर परियोजना अपनी पिछली स्थिति से फिर शुरू होती है।",
  CANCELLED: "रद्द कर दी गई। आगे कोई जीवन-चक्र चरण लागू नहीं होता।",
};

export function branchStatusNote(status, lang = getLang()) {
  const map = lang === "hi" ? BRANCH_STATUSES_HI : BRANCH_STATUSES;
  return map[status] || BRANCH_STATUSES[status] || "";
}

/** Index of the active step in LIFECYCLE_STEPS; length means all done; -1 means off the main path. */
export function lifecycleIndex(status) {
  if (status === "COMPLETED") return LIFECYCLE_STEPS.length;
  if (status === "REJECTED") return 2;
  return LIFECYCLE_STEPS.indexOf(status); // ON_HOLD / CANCELLED -> -1
}

/** Display-only: drop a trailing "(synthetic)" parenthetical from an agency name; the full name stays in title/aria. */
export function shortAgencyName(name) {
  return String(name || "").replace(/\s*\(synthetic\)\s*$/i, "").trim() || String(name || "");
}

/** Progress verification status -> Tag tone (Pending = warning, Verified = ok, Rejected = danger). */
export function verificationTone(s) {
  if (s === "VERIFIED") return "ok";
  if (s === "REJECTED") return "error";
  return "warn";
}
export const VERIFICATION_LABELS = { UNVERIFIED: ["verify.status.pending", "Pending verification"], VERIFIED: ["verify.status.verified", "Verified"], REJECTED: ["verify.status.rejected", "Rejected"] };
