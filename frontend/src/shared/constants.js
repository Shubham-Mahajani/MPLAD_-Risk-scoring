// Label maps and ordered lists mirroring backend/app/shared/enums.py and service emitters.
import { getLang } from "../app/lang";

const toOptions = (order, labels) => order.map((value) => ({ value, label: labels[value] || value }));
const pickMap = (enMap, hiMap, lang = getLang()) => (lang === "hi" ? hiMap : enMap);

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

export const PROJECT_STATUS_LABELS_HI = {
  RECOMMENDED: "अनुशंसित",
  UNDER_FEASIBILITY_REVIEW: "व्यवहार्यता समीक्षा में",
  SANCTIONED: "स्वीकृत",
  REJECTED: "अस्वीकृत",
  AGENCY_ASSIGNED: "एजेंसी नियुक्त",
  IN_PROGRESS: "प्रगति पर",
  COMPLETION_REPORTED: "पूर्णता सूचित",
  UNDER_VERIFICATION: "सत्यापन के अधीन",
  COMPLETED: "पूर्ण",
  ON_HOLD: "रोक पर",
  CANCELLED: "रद्द",
};

export const PROJECT_STATUS_ORDER = Object.keys(PROJECT_STATUS_LABELS);
export const PROJECT_STATUS_OPTIONS = toOptions(PROJECT_STATUS_ORDER, PROJECT_STATUS_LABELS);
export function labelProjectStatus(status, lang = getLang()) {
  if (!status) return "-";
  return pickMap(PROJECT_STATUS_LABELS, PROJECT_STATUS_LABELS_HI, lang)[status] || status;
}
export function projectStatusOptions(lang = getLang()) {
  return toOptions(PROJECT_STATUS_ORDER, pickMap(PROJECT_STATUS_LABELS, PROJECT_STATUS_LABELS_HI, lang));
}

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
export const RECORD_STATUS_LABELS_HI = { ACTIVE: "सक्रिय", WITHDRAWN: "वापस लिया गया" };
export const RECORD_STATUS_ORDER = ["ACTIVE", "WITHDRAWN"];
export const RECORD_STATUS_OPTIONS = toOptions(RECORD_STATUS_ORDER, RECORD_STATUS_LABELS);
export function labelRecordStatus(status, lang = getLang()) {
  if (!status) return "-";
  return pickMap(RECORD_STATUS_LABELS, RECORD_STATUS_LABELS_HI, lang)[status] || status;
}
export function recordStatusOptions(lang = getLang()) {
  return toOptions(RECORD_STATUS_ORDER, pickMap(RECORD_STATUS_LABELS, RECORD_STATUS_LABELS_HI, lang));
}

export const ROLE_LABELS = {
  MP_OFFICE: "MP Office",
  DISTRICT_AUTHORITY: "District Authority",
  IMPLEMENTING_AGENCY: "Implementing Agency",
  DISTRICT_AUDITOR: "District Auditor",
  PLATFORM_ADMIN: "Platform Administrator",
};
export const ROLE_LABELS_HI = {
  MP_OFFICE: "सांसद कार्यालय",
  DISTRICT_AUTHORITY: "ज़िला प्राधिकरण",
  IMPLEMENTING_AGENCY: "कार्यदायी एजेंसी",
  DISTRICT_AUDITOR: "ज़िला लेखापरीक्षक",
  PLATFORM_ADMIN: "प्लेटफ़ॉर्म प्रशासक",
};
export const ROLE_ORDER = Object.keys(ROLE_LABELS);
export const ROLE_OPTIONS = toOptions(ROLE_ORDER, ROLE_LABELS);
export function labelRole(role, lang = getLang()) {
  if (!role) return lang === "hi" ? "अभी कोई भूमिका नहीं" : "No role yet";
  return pickMap(ROLE_LABELS, ROLE_LABELS_HI, lang)[role] || role;
}
export function roleOptions(lang = getLang()) {
  return toOptions(ROLE_ORDER, pickMap(ROLE_LABELS, ROLE_LABELS_HI, lang));
}

export const RISK_BAND_LABELS = {
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
  CRITICAL: "Critical",
  INSUFFICIENT_DATA: "Insufficient data",
  NOT_ASSESSED: "Not assessed",
};
export const RISK_BAND_LABELS_HI = {
  LOW: "कम",
  MEDIUM: "मध्यम",
  HIGH: "उच्च",
  CRITICAL: "अति-गंभीर",
  INSUFFICIENT_DATA: "अपर्याप्त डेटा",
  NOT_ASSESSED: "मूल्यांकन शेष",
};
export const RISK_BAND_ORDER = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INSUFFICIENT_DATA", "NOT_ASSESSED"];
export const RISK_BAND_OPTIONS = toOptions(RISK_BAND_ORDER, RISK_BAND_LABELS);
/** Bands the backend stores on assessments / accepts as risk_band filter (no INSUFFICIENT_DATA band). */
export const RISK_BAND_FILTER_OPTIONS = RISK_BAND_OPTIONS.filter((o) => o.value !== "INSUFFICIENT_DATA");
export function labelRiskBand(band, lang = getLang()) {
  if (!band) return "-";
  return pickMap(RISK_BAND_LABELS, RISK_BAND_LABELS_HI, lang)[band] || band;
}
export function riskBandOptions(lang = getLang()) {
  return toOptions(RISK_BAND_ORDER, pickMap(RISK_BAND_LABELS, RISK_BAND_LABELS_HI, lang));
}
export function riskBandFilterOptions(lang = getLang()) {
  return riskBandOptions(lang).filter((o) => o.value !== "INSUFFICIENT_DATA");
}

export const REVIEW_PRIORITY_LABELS = {
  CRITICAL: "Review first",
  HIGH: "High review priority",
  MEDIUM: "Routine review",
  LOW: "Low review priority",
  NOT_ASSESSED: "Insufficient data - complete records before prioritising",
};
export const REVIEW_PRIORITY_LABELS_HI = {
  CRITICAL: "प्राथमिक समीक्षा",
  HIGH: "उच्च समीक्षा प्राथमिकता",
  MEDIUM: "नियमित समीक्षा",
  LOW: "कम समीक्षा प्राथमिकता",
  NOT_ASSESSED: "अपर्याप्त डेटा — प्राथमिकता तय करने से पहले रिकॉर्ड पूरे करें",
};
export function labelReviewPriority(band, lang = getLang()) {
  return pickMap(REVIEW_PRIORITY_LABELS, REVIEW_PRIORITY_LABELS_HI, lang)[band] || band || "-";
}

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
export const DETECTORS_HI = {
  COST_OUTLIER: {
    label: "लागत विसंगति",
    short: "लागत",
    description:
      "इकाई लागत की तुलना संदर्भ दर, उसी ज़िले के समकक्षों या क्षेत्रीय समकक्षों से करता है। उच्च इकाई लागत सत्यापन का संकेत है, कोई निष्कर्ष नहीं।",
  },
  PAYMENT_PROGRESS_GAP: {
    label: "भुगतान बनाम प्रगति अंतर",
    short: "भुगतान अंतर",
    description:
      "स्वीकृत राशि के अब तक हुए भुगतान हिस्से की तुलना रिपोर्ट की गई भौतिक प्रगति से करता है। चरणबद्ध भुगतान या रिपोर्टिंग देरी से यह अंतर वैध हो सकता है।",
  },
  DUPLICATE_SCOPE: {
    label: "संभावित दोहरा कार्यक्षेत्र",
    short: "दोहराव",
    description:
      "ज़िले में समान पाठ, निकट स्थान, समान कार्यक्षेत्र और अतिव्यापी तिथियों वाली अन्य परियोजना खोजता है। समानता केवल सत्यापन का संकेत है, दोहराव का निष्कर्ष नहीं।",
  },
  CONTRACTOR_CONCENTRATION: {
    label: "ठेकेदार संकेंद्रण",
    short: "संकेंद्रण",
    description:
      "ज़िले और श्रेणी समूह में ठेकेदार भुगतान के संकेंद्रण (HHI) को मापता है। उच्च संकेंद्रण स्थानीय बाज़ार संरचना को भी दर्शा सकता है।",
  },
};
export function getDetectorInfo(type, lang = getLang()) {
  const map = pickMap(DETECTORS, DETECTORS_HI, lang);
  return map[type] || DETECTORS[type] || null;
}

export const DETECTOR_LABELS = Object.fromEntries(DETECTOR_ORDER.map((k) => [k, DETECTORS[k].label]));
export const DETECTOR_WEIGHTS_NOTE =
  "Weights come from the active scoring configuration (shown on each assessment). Detectors with no data are excluded and reduce coverage; unavailable is never treated as zero risk.";
export const DETECTOR_WEIGHTS_NOTE_HI =
  "भार सक्रिय स्कोरिंग कॉन्फ़िगरेशन से आते हैं (प्रत्येक मूल्यांकन पर दर्शाए जाते हैं)। डेटा रहित डिटेक्टर हटा दिए जाते हैं और कवरेज घटाते हैं; अनुपलब्ध को कभी शून्य जोखिम नहीं माना जाता।";
export function detectorWeightsNote(lang = getLang()) {
  return lang === "hi" ? DETECTOR_WEIGHTS_NOTE_HI : DETECTOR_WEIGHTS_NOTE;
}

export const CONFIDENCE_LABELS = { HIGH: "High", MEDIUM: "Medium", LOW: "Low", NONE: "None" };
export const CONFIDENCE_LABELS_HI = { HIGH: "उच्च", MEDIUM: "मध्यम", LOW: "कम", NONE: "कोई नहीं" };
export function labelConfidence(c, lang = getLang()) {
  if (!c) return "-";
  return pickMap(CONFIDENCE_LABELS, CONFIDENCE_LABELS_HI, lang)[c] || c;
}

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
  PROJECT_PROGRESS_VERIFIED: "Progress verified",
  PROJECT_PROGRESS_REJECTED: "Progress rejected",
  RISK_ASSESSMENT_RUN: "Risk assessment run",
  SCORING_CONFIG_CREATED: "Scoring configuration created",
  BENCHMARK_CREATED: "Benchmark created",
  PRICE_INDEX_CREATED: "Price index created",
  INVESTIGATION_CREATED: "Investigation created",
  INVESTIGATION_ASSIGNED: "Investigation assigned",
  INVESTIGATION_STATUS_CHANGED: "Investigation status changed",
  INVESTIGATION_NOTE_ADDED: "Investigation note added",
  INVESTIGATION_OUTCOME_RECORDED: "Investigation outcome recorded",
  EVIDENCE_UPLOADED: "Evidence uploaded",
  EVIDENCE_VERSION_UPLOADED: "New evidence version uploaded",
  EVIDENCE_DOWNLOADED: "Evidence downloaded",
  EVIDENCE_HASH_VERIFIED: "Evidence hash checked",
  AI_BRIEF_GENERATED: "AI draft brief generated",
  AI_BRIEF_FAILED: "AI draft failed",
  REPORT_EXPORTED: "Report exported",
  AUDIT_CHAIN_VERIFIED: "Audit chain verified",
};
export const AUDIT_ACTION_LABELS_HI = {
  USER_FIRST_SIGN_IN: "उपयोगकर्ता प्रथम साइन-इन",
  USER_BOOTSTRAP_ADMIN: "बूटस्ट्रैप प्रशासक",
  USER_ACCESS_UPDATED: "उपयोगकर्ता पहुँच अद्यतन",
  ADMIN_SUPPORT_ACCESS: "प्रशासक सहायता पहुँच",
  INGESTION_PREVIEWED: "आयात पूर्वावलोकन",
  INGESTION_CONFIRMED: "आयात पुष्ट",
  RECORD_UPDATED_BY_IMPORT: "आयात द्वारा रिकॉर्ड अद्यतन",
  RECORD_WITHDRAWN_BY_IMPORT: "आयात द्वारा रिकॉर्ड वापस लिया गया",
  PROJECT_RECOMMENDED: "परियोजना अनुशंसित",
  PROJECT_AGENCY_ASSIGNED: "एजेंसी नियुक्त",
  PROJECT_FEASIBILITY_REVIEWED: "व्यवहार्यता समीक्षा पूर्ण",
  PROJECT_SANCTION_DECIDED: "स्वीकृति निर्णय लिया गया",
  PROJECT_STATUS_CHANGED: "परियोजना स्थिति बदली गई",
  PROJECT_PAYMENT_RECORDED: "भुगतान दर्ज किया गया",
  PROJECT_PROGRESS_REPORTED: "प्रगति रिपोर्ट की गई",
  PROJECT_PROGRESS_VERIFIED: "प्रगति सत्यापित",
  PROJECT_PROGRESS_REJECTED: "प्रगति अस्वीकृत",
  EVIDENCE_VERSION_UPLOADED: "साक्ष्य का नया संस्करण अपलोड किया गया",
  RISK_ASSESSMENT_RUN: "जोखिम मूल्यांकन चलाया गया",
  SCORING_CONFIG_CREATED: "स्कोरिंग कॉन्फ़िगरेशन बनाया गया",
  BENCHMARK_CREATED: "बेंचमार्क बनाया गया",
  PRICE_INDEX_CREATED: "मूल्य सूचकांक बनाया गया",
  INVESTIGATION_CREATED: "जाँच खोली गई",
  INVESTIGATION_ASSIGNED: "जाँच सौंपी गई",
  INVESTIGATION_STATUS_CHANGED: "जाँच स्थिति बदली गई",
  INVESTIGATION_NOTE_ADDED: "जाँच टिप्पणी जोड़ी गई",
  INVESTIGATION_OUTCOME_RECORDED: "जाँच परिणाम दर्ज",
  EVIDENCE_UPLOADED: "साक्ष्य अपलोड किया गया",
  EVIDENCE_DOWNLOADED: "साक्ष्य डाउनलोड किया गया",
  EVIDENCE_HASH_VERIFIED: "साक्ष्य हैश सत्यापित",
  AI_BRIEF_GENERATED: "एआई मसौदा तैयार",
  AI_BRIEF_FAILED: "एआई मसौदा विफल",
  REPORT_EXPORTED: "रिपोर्ट निर्यात की गई",
  AUDIT_CHAIN_VERIFIED: "ऑडिट श्रृंखला सत्यापित",
};
export const AUDIT_ACTIONS = Object.keys(AUDIT_ACTION_LABELS);
export const AUDIT_ACTION_OPTIONS = toOptions(AUDIT_ACTIONS, AUDIT_ACTION_LABELS);
export function auditActionOptions(lang = getLang()) {
  return toOptions(AUDIT_ACTIONS, pickMap(AUDIT_ACTION_LABELS, AUDIT_ACTION_LABELS_HI, lang));
}
/** Investigation/evidence actions are emitted by another owner; unknown actions get a humanised fallback. */
export function auditActionLabel(action, lang = getLang()) {
  if (!action) return "-";
  const map = pickMap(AUDIT_ACTION_LABELS, AUDIT_ACTION_LABELS_HI, lang);
  return map[action] || action.toLowerCase().replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

export const SYNTHETIC_NOTICE = "Synthetic demonstration data. Risk signals support review; they are not findings.";
export const SYNTHETIC_NOTICE_HI = "कृत्रिम प्रदर्शन डेटा। जोखिम संकेत समीक्षा में सहायता करते हैं; वे निष्कर्ष नहीं हैं।";
export function syntheticNotice(lang = getLang()) {
  return lang === "hi" ? SYNTHETIC_NOTICE_HI : SYNTHETIC_NOTICE;
}
