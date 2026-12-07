// Mirror of backend/app/core/rbac.py PERMISSIONS (keep in sync; preview only).
const MP = "MP_OFFICE", DA = "DISTRICT_AUTHORITY", IA = "IMPLEMENTING_AGENCY", AUD = "DISTRICT_AUDITOR", ADM = "PLATFORM_ADMIN";
export const ROLES = [MP, DA, IA, AUD, ADM];
const ALL = ROLES;
export const PERMISSIONS = {
  "project.create_recommendation": [MP],
  "project.view": [MP, DA, IA, AUD, ADM],
  "project.view_payments": [DA, IA, AUD],
  "project.view_progress": [MP, DA, IA, AUD],
  "project.view_documents": [DA, IA, AUD],
  "project.assign_agency": [DA],
  "ingestion.upload": [DA, AUD],
  "audit.view": ALL,
  "users.manage": [ADM],
  "risk.run": [AUD, ADM],
  "risk.view": [AUD, DA],
  "reference.view": ALL,
  "project.feasibility_review": [DA],
  "project.sanction": [DA],
  "project.update_status": [DA],
  "project.record_payment": [DA],
  "project.update_progress": [IA],
  "project.verify_progress": [DA],
  "dashboard.view": [MP, DA, IA, AUD],
  "risk.view_config": [AUD, DA, ADM],
  "risk.manage_config": [ADM],
  "investigation.view": [AUD, DA],
  "investigation.create": [AUD],
  "investigation.manage": [AUD],
  "investigation.note": [AUD],
  "investigation.outcome": [AUD],
  "evidence.view": [DA, IA, AUD],
  "evidence.upload": [DA, IA, AUD],
  "evidence.verify": [DA, IA, AUD],
  "ai.brief": [AUD],
  "report.export": [AUD, DA],
  "audit.verify": [AUD, DA, ADM],
};
export const can = (role, perm) => (PERMISSIONS[perm] || []).includes(role);
export const permissionsFor = (role) => Object.keys(PERMISSIONS).filter((p) => can(role, p)).sort();
