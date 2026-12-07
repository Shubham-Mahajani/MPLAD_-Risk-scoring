// UI preview mock backend (dev-only): an axios adapter that serves SYNTHETIC fixtures with the real response
// envelopes ({data, meta} / {error}) and role-aware RBAC + scoping. Imported only when REACT_APP_UI_PREVIEW=true.
import { useMemo } from "react";
import axios from "axios";
import { can, permissionsFor, ROLES } from "./rbac";
import { getMockMode, getPreviewRole } from "./role";
import { AGENCIES, JURISDICTIONS, ME_BY_ROLE, USERS, agency, jref } from "./fixtures/people";
import { buildProjects, CONTRACTORS, NEXT_NUMBER } from "./fixtures/projects";
import { BANDS, BENCHMARKS, CONFIGS, PRICE_INDICES, RECIPES, assemble, buildAssessments } from "./fixtures/risk";
import { AUDIT_EVENTS } from "./fixtures/audit";
import { BATCH_DONE, BATCH_ERR, BATCH_WARN } from "./fixtures/ingestion";
import { investigationRoutes } from "./investigationsApi";
import { progressRoutes } from "./progressApi";
import { seedProgress } from "./fixtures/progress";

const clone = (x) => JSON.parse(JSON.stringify(x));
const NOW = () => new Date().toISOString();
const ADMIN_FIELDS = ["id", "source_project_id", "title", "category", "district_id", "project_status", "is_synthetic", "created_at"];
const PROJECT_FIELDS = ["id", "record_status", "version", "source_namespace", "source_project_id", "title", "category", "district_id", "location_name",
  "sanctioned_amount", "estimated_amount", "quantity", "unit_of_measure", "project_status", "implementing_agency_id", "start_date", "expected_end_date", "is_synthetic", "created_at"];
const DETAIL_FIELDS = [...PROJECT_FIELDS, "description", "latitude", "longitude", "specifications", "recommended_at", "sanctioned_at", "ingestion_batch_id",
  "source_row_reference", "original_values", "updated_at", "feasibility_notes", "sanction_notes", "sanctioned_by_user_id"];
const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k] ?? null]));

// ---- in-memory state (resets on page reload) -------------------------------------------------------------------
let S = null;
function state() {
  if (S) return S;
  const projects = buildProjects();
  seedProgress(projects);
  S = {
    projects,
    assessments: buildAssessments(projects),
    configs: clone(CONFIGS), benchmarks: clone(BENCHMARKS), indices: clone(PRICE_INDICES),
    audit: clone(AUDIT_EVENTS), users: clone(USERS),
    batches: [clone(BATCH_ERR), clone(BATCH_WARN), clone(BATCH_DONE)], seq: { batch: 5, project: NEXT_NUMBER, cfg: 3, bm: 10, pi: 100, pay: 1000, ra: 100 },
  };
  return S;
}

class ApiErr extends Error {
  constructor(status, code, message, details = []) { super(message); this.status = status; this.code = code; this.details = details; }
}
const forbid = (msg = "You do not have permission to perform this action.") => new ApiErr(403, "FORBIDDEN", msg);
const notFound = (what = "Record") => new ApiErr(404, "NOT_FOUND", `${what} not found.`);
const invalid = (message, details = []) => new ApiErr(422, "VALIDATION_ERROR", message, details);
const conflict = (message, details = []) => new ApiErr(409, "INVALID_STATE_TRANSITION", message, details);
const need = (ctx, perm) => { if (!can(ctx.role, perm)) throw forbid(); };
const meta = (extra = {}) => ({ request_id: `req-preview-${Math.random().toString(16).slice(2, 10)}`, ...extra });
const ok = (data, status = 200) => ({ status, body: { data, meta: meta() } });
function paged(items, params, defSize = 20) {
  const page = Math.max(1, Number(params.page) || 1), size = Math.max(1, Math.min(100, Number(params.page_size) || defSize));
  return { status: 200, body: { data: items.slice((page - 1) * size, page * size), meta: meta({ page, page_size: size, total: items.length }) } };
}

// ---- visibility / scoping ------------------------------------------------------------------------------------
function scopeDistricts(me) {
  const ids = new Set();
  (me.jurisdictions || []).forEach((j) => {
    if (j.jurisdiction_type === "DISTRICT") ids.add(j.id);
    if (j.jurisdiction_type === "CONSTITUENCY" && j.parent_jurisdiction_id) ids.add(j.parent_jurisdiction_id);
    if (j.jurisdiction_type === "STATE") JURISDICTIONS.filter((x) => x.parent_jurisdiction_id === j.id).forEach((x) => ids.add(x.id));
  });
  return ids;
}
function visible(ctx, p) {
  if (ctx.role === "PLATFORM_ADMIN") return true;
  if (ctx.role === "IMPLEMENTING_AGENCY") return p.assignments.some((a) => a.implementing_agency_id === ctx.me.agency_id && a.assignment_status === "ACTIVE");
  return scopeDistricts(ctx.me).has(p.district_id);
}
const jname = (id) => JURISDICTIONS.find((j) => j.id === id)?.name || null;
function summary(ctx, p) {
  if (ctx.role === "PLATFORM_ADMIN") return { ...pick(p, ADMIN_FIELDS), district_name: jname(p.district_id) };
  return { ...pick(p, PROJECT_FIELDS), implementing_agency_name: agency(p.implementing_agency_id)?.name || null, district_name: jname(p.district_id) };
}
const latestAssessment = (id) => state().assessments.find((a) => a.project_id === id && a.is_latest) || null;

// Mirrors backend project_management.service.next_statuses
const TERMINAL = ["COMPLETED", "CANCELLED", "REJECTED"];
const TRANSITIONS = { AGENCY_ASSIGNED: ["IN_PROGRESS"], IN_PROGRESS: ["COMPLETION_REPORTED"], COMPLETION_REPORTED: ["UNDER_VERIFICATION"], UNDER_VERIFICATION: ["COMPLETED", "IN_PROGRESS"] };
function nextStatuses(cur, prev) {
  if (TERMINAL.includes(cur)) return [];
  if (cur === "ON_HOLD") return [...(prev && !TERMINAL.includes(prev) ? [prev] : []), "CANCELLED"];
  return [...new Set([...(TRANSITIONS[cur] || []), "ON_HOLD", "CANCELLED"])].sort();
}

function detail(ctx, p) {
  if (ctx.role === "PLATFORM_ADMIN") return { ...summary(ctx, p), access_note: "Platform Administrator support view: metadata only." };
  const d = pick(p, DETAIL_FIELDS);
  d.allowed_transitions = can(ctx.role, "project.update_status") && p.record_status === "ACTIVE" ? nextStatuses(p.project_status, p._prevStatus) : [];
  d.district = clone(JURISDICTIONS.find((j) => j.id === p.district_id));
  d.implementing_agency = clone(agency(p.implementing_agency_id));
  d.assignments = clone(p.assignments);
  if (can(ctx.role, "project.view_payments")) {
    d.payments = clone(p.payments);
    const active = p.payments.filter((x) => x.record_status === "ACTIVE").map((x) => Number(x.amount));
    d.payments_total = active.length ? active.reduce((a, b) => a + b, 0).toFixed(2) : null;
  }
  if (can(ctx.role, "project.view_progress")) d.progress_updates = clone(p.progress_updates);
  if (can(ctx.role, "project.view_documents")) d.documents = clone(EXTRA.docOverlay(p, p.documents));
  if (can(ctx.role, "risk.view")) d.latest_assessment = clone(latestAssessment(p.id));
  const b = state().batches.find((x) => x.id === p.ingestion_batch_id);
  d.source_batch = b ? pick(b, ["id", "original_filename", "file_sha256", "uploaded_at", "status", "confirmed_at"]) : null;
  return d;
}

function project(ctx, id) {
  const p = state().projects.find((x) => x.id === id);
  if (!p || !visible(ctx, p)) throw notFound("Project");
  return p;
}
function editable(ctx, id) {
  const p = project(ctx, id);
  if (p.record_status !== "ACTIVE") throw conflict("This project record is withdrawn and cannot be changed.");
  return p;
}
function forced(body) {
  const t = JSON.stringify(body || {});
  if (t.includes("FORCE409")) throw conflict("This record was changed by someone else. Reload and try again.", [{ message: "Preview: forced 409 (text contained FORCE409)." }]);
  if (t.includes("FORCE422")) throw invalid("Preview: forced validation error (text contained FORCE422).", [{ loc: ["body", "reason"], message: "Preview forced error on this field." }]);
}
function audit(ctx, action, entity_type, entity_id, metadata = {}, jurisdiction) {
  const ev = state().audit;
  const seq = (ev[0]?.sequence || 0) + 1;
  ev.unshift({ id: `aud-${String(seq).padStart(4, "0")}`, sequence: seq, occurred_at: NOW(), actor_user_id: ctx.me.id, actor_email: ctx.me.email, action, entity_type, entity_id,
    jurisdiction_id: jurisdiction !== undefined ? jurisdiction : (ctx.me.jurisdictions?.[0]?.id || null), request_id: `req-preview-${seq}`, metadata, previous_event_hash: ev[0]?.event_hash || "0".repeat(64),
    event_hash: (seq.toString(16).padStart(8, "0") + "9e3779b9".repeat(7)).slice(0, 64) });
}
const bump = (p) => { p.version += 1; p.updated_at = NOW(); };
const required = (v, label) => { if (!v || !String(v).trim() || String(v).trim().length < 3) throw invalid(`${label} is required.`, [{ loc: ["body", label.toLowerCase()], message: `${label} must be at least 3 characters.` }]); };

// ---- dashboard -----------------------------------------------------------------------------------------------
function dashboard(ctx, params) {
  const st = state();
  let scoped = st.projects.filter((p) => visible(ctx, p) && p.record_status === "ACTIVE");
  if (params.district_id) scoped = scoped.filter((p) => p.district_id === params.district_id);
  const by_status = Object.fromEntries(["RECOMMENDED", "UNDER_FEASIBILITY_REVIEW", "SANCTIONED", "REJECTED", "AGENCY_ASSIGNED", "IN_PROGRESS", "COMPLETION_REPORTED", "UNDER_VERIFICATION", "COMPLETED", "ON_HOLD", "CANCELLED"].map((s) => [s, 0]));
  scoped.forEach((p) => { by_status[p.project_status] += 1; });
  const total = scoped.length;
  const bandCounts = (list) => {
    const b = { LOW: 0, MEDIUM: 0, HIGH: 0, CRITICAL: 0, NOT_ASSESSED: 0 };
    list.forEach((p) => { const a = latestAssessment(p.id); if (a) b[a.risk_band] += 1; });
    b.NOT_ASSESSED += Math.max(0, list.length - (b.LOW + b.MEDIUM + b.HIGH + b.CRITICAL + b.NOT_ASSESSED));
    return b;
  };
  let risk_bands = {}, detector_triggers = {}, average_coverage = null, average_data_completeness = null;
  if (can(ctx.role, "risk.view")) {
    risk_bands = bandCounts(scoped);
    detector_triggers = { COST_OUTLIER: 0, PAYMENT_PROGRESS_GAP: 0, DUPLICATE_SCOPE: 0, CONTRACTOR_CONCENTRATION: 0 };
    const la = scoped.map((p) => latestAssessment(p.id)).filter(Boolean);
    la.forEach((a) => a.detectors.forEach((d) => { if (d.available && d.normalised_score >= 25) detector_triggers[d.detector_type] += 1; }));
    if (la.length) {
      average_coverage = la.reduce((s, a) => s + a.coverage_score, 0) / la.length;
      average_data_completeness = la.reduce((s, a) => s + a.data_completeness.score, 0) / la.length;
    }
  }
  const investigations_by_status = EXTRA.counts(ctx);
  const sum = (arr) => arr.reduce((s, x) => s + x, 0);
  const financials = { total_sanctioned: sum(scoped.map((p) => Number(p.sanctioned_amount || 0))).toFixed(2), total_paid: null };
  if (can(ctx.role, "project.view_payments")) financials.total_paid = sum(scoped.flatMap((p) => p.payments.filter((x) => x.record_status === "ACTIVE").map((x) => Number(x.amount)))).toFixed(2);
  let average_reported_progress = null;
  if (can(ctx.role, "project.view_progress")) {
    const last = scoped.map((p) => p.progress_updates.slice(-1)[0]).filter(Boolean).map((x) => Number(x.reported_physical_progress));
    average_reported_progress = last.length ? sum(last) / last.length : null;
  }
  const districts = [...new Set(scoped.map((p) => p.district_id))].map((did) => {
    const list = scoped.filter((p) => p.district_id === did);
    return { district_id: did, district_name: jname(did), projects_total: list.length, total_sanctioned: sum(list.map((p) => Number(p.sanctioned_amount || 0))).toFixed(2), risk_bands: can(ctx.role, "risk.view") ? bandCounts(list) : {} };
  }).sort((a, b) => a.district_name.localeCompare(b.district_name));
  const scope = ["MP_OFFICE", "DISTRICT_AUTHORITY", "DISTRICT_AUDITOR"].includes(ctx.role) ? [...scopeDistricts(ctx.me)].sort() : [];
  const recent_activity = st.audit.filter((e) => ["MP_OFFICE", "DISTRICT_AUTHORITY", "DISTRICT_AUDITOR"].includes(ctx.role) ? scope.includes(e.jurisdiction_id) : e.actor_user_id === ctx.me.id)
    .slice(0, 10).map((e) => ({ action: e.action, entity_type: e.entity_type, entity_id: e.entity_id || "", occurred_at: e.occurred_at }));
  return ok({
    scope: { role: ctx.role, district_ids: scope }, projects_total: total, projects_by_status: by_status, risk_bands, investigations_by_status, financials, average_reported_progress,
    progress_verification: PROG.counts(ctx, scoped), recent_activity, is_synthetic_data: true, detector_triggers, average_coverage, average_data_completeness, districts,
    disclaimer: "Risk bands are review-priority signals requiring verification; they are not fraud probabilities.",
  });
}

// ---- risk ----------------------------------------------------------------------------------------------------
function queue(ctx, q) {
  need(ctx, "risk.view");
  const st = state();
  let rows = st.assessments.filter((a) => a.is_latest).map((a) => ({ a, p: st.projects.find((x) => x.id === a.project_id) }))
    .filter(({ p }) => p && visible(ctx, p) && p.record_status === "ACTIVE");
  if (q.district_id) rows = rows.filter(({ p }) => p.district_id === q.district_id);
  const band_counts = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0, NOT_ASSESSED: 0 };
  rows.forEach(({ a }) => { if (a.risk_band in band_counts) band_counts[a.risk_band] += 1; });
  if (q.risk_band) rows = rows.filter(({ a }) => a.risk_band === q.risk_band);
  rows.sort((x, y) => (x.a.status === "INSUFFICIENT_DATA") - (y.a.status === "INSUFFICIENT_DATA") || (y.a.overall_risk_score ?? -1) - (x.a.overall_risk_score ?? -1) || x.p.source_project_id.localeCompare(y.p.source_project_id));
  const items = rows.map(({ a, p }) => {
    const { scoring_config, ...rest } = clone(a);
    return { ...rest, weights: scoring_config.weights, project: { id: p.id, source_project_id: p.source_project_id, title: p.title, district_name: jname(p.district_id), category: p.category, is_synthetic: true } };
  });
  const res = paged(items, q, 25);
  res.body.meta.band_counts = band_counts;
  return res;
}

function runAssessments(ctx, body) {
  need(ctx, "risk.run");
  const st = state();
  const ids = (body?.project_ids?.length ? body.project_ids : st.projects.map((p) => p.id));
  const done = [];
  ids.forEach((id) => {
    const p = st.projects.find((x) => x.id === id);
    if (!p || !visible(ctx, p) || p.record_status !== "ACTIVE" || !RECIPES[p._n]) return;
    const prev = st.assessments.filter((a) => a.project_id === id);
    prev.forEach((a) => { a.is_latest = false; });
    const a = assemble(p, RECIPES[p._n], Math.max(0, ...prev.map((x) => x.assessment_version)) + 1, 1, true, NOW());
    a.id = `ra-${p._n}-v${a.assessment_version}-${st.seq.ra++}`;
    st.assessments.unshift(a);
    done.push(a.id);
  });
  audit(ctx, "RISK_ASSESSMENT_RUN", "risk_assessment", done[0] || null, { assessed: done.length });
  return ok({ assessed: done.length, assessment_ids: done, scoring_config_version: st.configs.find((c) => c.is_active)?.version || "demo-v2" }, 201);
}

// ---- ingestion -----------------------------------------------------------------------------------------------
const batchPayload = (b, full = true) => {
  const { issues, issues_truncated, preview_projects, diff, ...rest } = clone(b);
  return full ? { ...rest, issues, issues_truncated, preview_projects, diff } : rest;
};
function ingestionPreview(ctx, data) {
  need(ctx, "ingestion.upload");
  const f = data && typeof data.get === "function" ? data.get("file") : null;
  const name = f?.name || "upload.xlsx";
  if (/toolarge/i.test(name)) throw new ApiErr(413, "FILE_TOO_LARGE", "The file exceeds the 10 MB limit.");
  if (!/\.(xlsx|csv)$/i.test(name)) throw new ApiErr(415, "UNSUPPORTED_FILE_TYPE", "Only .xlsx workbooks or .csv project files can be imported.");
  const st = state();
  const tpl = /error|bad|invalid/i.test(name) ? BATCH_ERR : BATCH_WARN;
  const b = clone(tpl);
  b.id = `bat-${String(st.seq.batch++).padStart(4, "0")}`;
  b.original_filename = name;
  b.uploaded_at = NOW();
  b.uploaded_by = ctx.me.id;
  const dup = st.batches.find((x) => x.file_sha256 === b.file_sha256);
  if (dup) {
    b.issues = [ISSUE_DUP(dup.id), ...b.issues];
    b.summary.warning_count += 1; b.warning_count += 1;
  }
  st.batches.unshift(b);
  audit(ctx, "INGESTION_PREVIEWED", "ingestion_batch", b.id, { filename: name });
  return ok(batchPayload(b), 201);
}
const ISSUE_DUP = (id) => ({ sheet: null, row: null, column: null, severity: "WARNING", code: "DUPLICATE_FILE", message: `An identical file (same SHA-256) was already imported in batch ${id}.` });
function ingestionConfirm(ctx, id, options) {
  need(ctx, "ingestion.upload");
  const b = state().batches.find((x) => x.id === id);
  if (!b) throw notFound("Import batch");
  if (b.status !== "PREVIEWED") throw conflict("This import batch has already been confirmed.");
  if (JSON.stringify(options || {}).includes("FORCE409")) throw conflict("Existing records changed since this preview. Upload the workbook again to review a fresh diff.");
  const opts = { apply_updates: !!options?.apply_updates, withdraw_missing: !!options?.withdraw_missing };
  if (!b.summary.can_confirm) throw invalid("Nothing would change with the selected options.", (b.summary.blocking_errors || []).map((m) => ({ message: m })));
  const d = b.summary.diff, tot = (k) => Object.values(d).reduce((n, c) => n + c[k], 0);
  b.status = "CONFIRMED"; b.confirmed_by = ctx.me.id; b.confirmed_at = NOW(); b.confirm_options = opts;
  b.summary.created = { projects: d.projects.new, payments: d.payments.new, progress: d.progress.new, documents: d.documents.new, contractors: 4,
    updated: opts.apply_updates ? tot("updated") : 0, withdrawn: opts.withdraw_missing ? tot("removed") : 0, conflicting_skipped: tot("conflicting") };
  audit(ctx, "INGESTION_CONFIRMED", "ingestion_batch", b.id, { options: opts });
  return ok(batchPayload(b));
}

// ---- users ---------------------------------------------------------------------------------------------------
function updateUser(ctx, id, body) {
  need(ctx, "users.manage");
  const st = state();
  const u = st.users.find((x) => x.id === id);
  if (!u) throw notFound("User");
  const role = body.role || null;
  const activeAdmins = st.users.filter((x) => x.role === "PLATFORM_ADMIN" && x.is_active).length;
  if (u.role === "PLATFORM_ADMIN" && u.is_active && (role !== "PLATFORM_ADMIN" || body.is_active === false) && activeAdmins <= 1) throw conflict("At least one active Platform Administrator must remain.");
  if (role === "IMPLEMENTING_AGENCY" && !body.agency_id) throw invalid("An Implementing Agency user must be linked to an agency.");
  if (body.agency_id && !agency(body.agency_id)) throw invalid("Agency not found.");
  u.role = role; u.is_active = body.is_active !== false;
  u.agency_id = role === "IMPLEMENTING_AGENCY" ? body.agency_id : null;
  u.agency = u.agency_id ? { id: u.agency_id, name: agency(u.agency_id).name } : null;
  u.jurisdictions = (body.jurisdiction_ids || []).map((j) => jref(j));
  audit(ctx, "USER_ACCESS_UPDATED", "user", u.id, { role });
  return ok(clone(u));
}

// ---- routes --------------------------------------------------------------------------------------------------
const ROUTES = [
  ["GET", /^\/auth\/me$/, (c) => ok({ ...clone(c.me), permissions: permissionsFor(c.role), access_pending: false })],
  ["GET", /^\/auth\/roles$/, (c) => { need(c, "users.manage"); return ok(ROLES); }],
  ["GET", /^\/admin\/users$/, (c) => { need(c, "users.manage"); return ok(clone(state().users)); }],
  ["PATCH", /^\/admin\/users\/([^/]+)$/, (c, m) => updateUser(c, m[1], c.body || {})],
  ["GET", /^\/jurisdictions$/, (c) => { need(c, "reference.view"); const t = c.params.jurisdiction_type; return ok(clone(JURISDICTIONS.filter((j) => !t || j.jurisdiction_type === t))); }],
  ["GET", /^\/agencies$/, (c) => { need(c, "reference.view"); return ok(clone(AGENCIES.filter((a) => !c.params.district_id || a.district_id === c.params.district_id))); }],

  ["GET", /^\/projects$/, (c) => {
    need(c, "project.view");
    const q = c.params, text = (q.q || "").toLowerCase().trim();
    const items = state().projects.filter((p) => visible(c, p) && p.record_status === (q.record_status || "ACTIVE")
      && (!text || p.title.toLowerCase().includes(text) || p.source_project_id.toLowerCase().includes(text))
      && (!q.district_id || p.district_id === q.district_id) && (!q.category || p.category === q.category) && (!q.project_status || p.project_status === q.project_status))
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || a.source_project_id.localeCompare(b.source_project_id));
    const res = paged(items.map((p) => summary(c, p)), q);
    if (q.include_facets) {
      const scoped = state().projects.filter((p) => visible(c, p) && p.record_status === (q.record_status || "ACTIVE"));
      const distMap = new Map();
      scoped.forEach((p) => { if (p.district_id && !distMap.has(p.district_id)) distMap.set(p.district_id, jname(p.district_id)); });
      res.body.meta.facets = {
        districts: [...distMap.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
        categories: [...new Set(scoped.map((p) => p.category).filter(Boolean))].sort(),
        agencies: c.role === "PLATFORM_ADMIN" ? [] : [...new Set(scoped.map((p) => agency(p.implementing_agency_id)?.name).filter(Boolean))].sort(),
      };
    }
    return res;
  }],
  ["POST", /^\/projects$/, (c) => {
    need(c, "project.create_recommendation");
    const b = c.body || {};
    forced(b); required(b.title, "Title");
    if (!b.district_id) throw invalid("District is required.", [{ loc: ["body", "district_id"], message: "Select a district." }]);
    if (!scopeDistricts(c.me).has(b.district_id)) throw forbid("The district is outside your assigned scope.");
    const st = state(), n = st.seq.project++;
    const p = { id: `prj-${String(n).padStart(3, "0")}`, record_status: "ACTIVE", version: 1, source_namespace: "MANUAL", source_project_id: `SYN-PRJ-${String(n).padStart(3, "0")}`,
      title: b.title.trim(), category: b.category || null, district_id: b.district_id, location_name: b.location_name || null, sanctioned_amount: null,
      estimated_amount: b.estimated_amount != null ? Number(b.estimated_amount).toFixed(2) : null, quantity: b.quantity != null ? String(b.quantity) : null, unit_of_measure: b.unit_of_measure || null,
      project_status: "RECOMMENDED", implementing_agency_id: null, start_date: null, expected_end_date: null, is_synthetic: true, created_at: NOW(), description: b.description || null,
      latitude: b.latitude ?? null, longitude: b.longitude ?? null, specifications: {}, recommended_at: NOW(), sanctioned_at: null, ingestion_batch_id: null, source_row_reference: null,
      original_values: {}, updated_at: NOW(), feasibility_notes: null, sanction_notes: null, sanctioned_by_user_id: null, _n: n, _prevStatus: null, _ctr: 1,
      assignments: [], payments: [], progress_updates: [], documents: [] };
    st.projects.unshift(p);
    audit(c, "PROJECT_RECOMMENDED", "project", p.id, {});
    return ok(detail(c, p), 201);
  }],
  ["GET", /^\/projects\/([^/]+)$/, (c, m) => { need(c, "project.view"); return ok(detail(c, project(c, m[1]))); }],
  ["POST", /^\/projects\/([^/]+)\/assignments$/, (c, m) => {
    need(c, "project.assign_agency");
    const p = editable(c, m[1]), b = c.body || {};
    forced(b); required(b.reason, "Reason");
    const a = agency(b.implementing_agency_id);
    if (!a || !a.is_active) throw invalid("Implementing agency not found or inactive.");
    if (a.district_id !== p.district_id) throw invalid("Agency belongs to a different district than the project.");
    if (["REJECTED", "CANCELLED", "COMPLETED"].includes(p.project_status)) throw conflict(`An agency cannot be assigned to a project in status ${p.project_status}.`);
    if (p.assignments.some((x) => x.assignment_status === "ACTIVE" && x.implementing_agency_id === a.id)) throw conflict("This agency is already the active assignment.");
    p.assignments.forEach((x) => { if (x.assignment_status === "ACTIVE") { x.assignment_status = "ENDED"; x.effective_to = NOW().slice(0, 10); } });
    p.assignments.unshift({ id: `asg-${p._n}-${Date.now()}`, implementing_agency_id: a.id, assigned_by_user_id: c.me.id, assigned_at: NOW(), effective_from: b.effective_from || NOW().slice(0, 10),
      effective_to: null, assignment_status: "ACTIVE", reason: b.reason, implementing_agency_name: a.name });
    p.implementing_agency_id = a.id;
    if (["RECOMMENDED", "SANCTIONED"].includes(p.project_status)) p.project_status = "AGENCY_ASSIGNED";
    bump(p); audit(c, "PROJECT_AGENCY_ASSIGNED", "project", p.id, { agency: a.id });
    return ok(clone(p.assignments[0]), 201);
  }],
  ["POST", /^\/projects\/([^/]+)\/feasibility$/, (c, m) => {
    need(c, "project.feasibility_review");
    const p = editable(c, m[1]), b = c.body || {};
    forced(b); required(b.feasibility_notes, "Feasibility notes");
    if (p.project_status !== "RECOMMENDED") throw conflict(`Feasibility review is not allowed for a project in status ${p.project_status}.`);
    p.project_status = b.decision === "FEASIBLE" ? "UNDER_FEASIBILITY_REVIEW" : "REJECTED"; p.feasibility_notes = b.feasibility_notes;
    bump(p); audit(c, "PROJECT_FEASIBILITY_REVIEWED", "project", p.id, { decision: b.decision });
    return ok(detail(c, p));
  }],
  ["POST", /^\/projects\/([^/]+)\/sanction$/, (c, m) => {
    need(c, "project.sanction");
    const p = editable(c, m[1]), b = c.body || {};
    forced(b); required(b.sanction_notes, "Sanction notes");
    if (p.project_status !== "UNDER_FEASIBILITY_REVIEW") throw conflict(`Sanction is not allowed for a project in status ${p.project_status}.`);
    if (b.decision === "SANCTION") {
      if (b.sanctioned_amount == null || b.sanctioned_amount === "") throw invalid("A sanctioned amount is required.", [{ loc: ["body", "sanctioned_amount"], message: "Enter the sanctioned amount." }]);
      p.project_status = "SANCTIONED"; p.sanctioned_amount = Number(b.sanctioned_amount).toFixed(2); p.sanctioned_at = b.sanctioned_at || NOW(); p.sanctioned_by_user_id = c.me.id;
    } else p.project_status = "REJECTED";
    p.sanction_notes = b.sanction_notes; bump(p); audit(c, "PROJECT_SANCTION_DECIDED", "project", p.id, { decision: b.decision });
    return ok(detail(c, p));
  }],
  ["PATCH", /^\/projects\/([^/]+)\/status$/, (c, m) => {
    need(c, "project.update_status");
    const p = editable(c, m[1]), b = c.body || {};
    forced(b); required(b.reason, "Reason");
    const allowed = nextStatuses(p.project_status, p._prevStatus);
    if (!allowed.includes(b.to_status)) throw conflict(`Status cannot change from ${p.project_status} to ${b.to_status}.`, [{ allowed }]);
    p._prevStatus = b.to_status === "ON_HOLD" ? p.project_status : null;
    p.project_status = b.to_status; bump(p);
    audit(c, "PROJECT_STATUS_CHANGED", "project", p.id, { to_status: b.to_status, reason: b.reason });
    return ok(detail(c, p));
  }],
  ["POST", /^\/projects\/([^/]+)\/payments$/, (c, m) => {
    need(c, "project.record_payment");
    const p = editable(c, m[1]), b = c.body || {};
    forced(b);
    if (!["SANCTIONED", "AGENCY_ASSIGNED", "IN_PROGRESS", "COMPLETION_REPORTED", "UNDER_VERIFICATION", "COMPLETED", "ON_HOLD"].includes(p.project_status)) throw conflict(`Payments cannot be recorded for a project in status ${p.project_status}.`);
    if (b.amount == null || Number.isNaN(Number(b.amount)) || Number(b.amount) < 0) throw invalid("A valid amount is required.", [{ loc: ["body", "amount"], message: "Enter a non-negative amount." }]);
    if (b.contractor_id && !CONTRACTORS.some((x) => x.id === b.contractor_id)) throw invalid("Contractor not found.", [{ field: "contractor_id" }]);
    const n = state().seq.pay++;
    const pay = { id: `pay-${p._n}-${n}`, source_payment_id: null, amount: Number(b.amount).toFixed(2), payment_date: b.payment_date, payment_stage: b.payment_stage || null, invoice_reference: b.invoice_reference || null,
      description: b.description || null, ingestion_batch_id: null, source_row_reference: null, is_synthetic: true, record_status: "ACTIVE", version: 1, contractor: CONTRACTORS.find((x) => x.id === b.contractor_id) || null };
    p.payments.push(pay); bump(p); audit(c, "PROJECT_PAYMENT_RECORDED", "project", p.id, { amount: pay.amount });
    return ok(clone(pay), 201);
  }],
  ["POST", /^\/projects\/([^/]+)\/progress-updates$/, (c, m) => {
    need(c, "project.update_progress");
    const p = editable(c, m[1]), b = c.body || {};
    forced(b);
    const v = Number(b.reported_physical_progress);
    if (b.reported_physical_progress === "" || Number.isNaN(v) || v < 0 || v > 100) throw invalid("Progress must be between 0 and 100.", [{ loc: ["body", "reported_physical_progress"], message: "Enter a value between 0 and 100." }]);
    const n = state().seq.pay++;
    const u = { id: `prg-${p._n}-${n}`, project_id: p.id, source_progress_id: null, reported_physical_progress: v.toFixed(2), progress_date: b.progress_date, milestone: b.milestone || null, verification_status: "UNVERIFIED",
      ingestion_batch_id: null, source_row_reference: null, record_status: "ACTIVE", version: 1, evidence_id: b.evidence_id || null, reported_by_user_id: c.me.id, reported_by: { id: c.me.id, display_name: c.me.display_name },
      reported_at: NOW(), reporting_agency_name: p.implementing_agency_id ? agency(p.implementing_agency_id)?.name || null : null,
      verified_physical_progress: null, verified_by_user_id: null, verified_by: null, verified_at: null, verification_note: null };
    p.progress_updates.push(u); bump(p); audit(c, "PROJECT_PROGRESS_REPORTED", "project", p.id, { progress: u.reported_physical_progress });
    return ok(clone(u), 201);
  }],

  ["GET", /^\/risk-queue$/, (c) => queue(c, c.params)],
  ["POST", /^\/risk-assessments$/, (c) => runAssessments(c, c.body)],
  ["GET", /^\/risk-assessments\/([^/]+)$/, (c, m) => { need(c, "risk.view"); const a = state().assessments.find((x) => x.id === m[1]); if (!a) throw notFound("Assessment"); return ok(clone(a)); }],
  ["GET", /^\/projects\/([^/]+)\/risk-assessments$/, (c, m) => {
    need(c, "risk.view"); project(c, m[1]);
    return paged(clone(state().assessments.filter((a) => a.project_id === m[1]).sort((a, b) => b.assessment_version - a.assessment_version)), c.params, 50);
  }],
  ["GET", /^\/risk-configs$/, (c) => { need(c, "risk.view_config"); const items = clone(state().configs); return { status: 200, body: { data: items, meta: meta({ page: 1, page_size: Math.max(items.length, 1), total: items.length }) } }; }],
  ["POST", /^\/risk-configs$/, (c) => {
    need(c, "risk.manage_config");
    const b = c.body || {}, st = state();
    forced(b);
    if (!b.version) throw invalid("Version is required.");
    if (st.configs.some((x) => x.version === b.version)) throw conflict(`Configuration version ${b.version} already exists.`);
    const total = Object.values(b.weights || {}).reduce((s, x) => s + Number(x), 0);
    if (Math.abs(total - 100) > 0.001) throw invalid("Detector weights must sum to 100.", [{ loc: ["body", "weights"], message: `Weights sum to ${total}.` }]);
    if (b.activate) st.configs.forEach((x) => { x.is_active = false; });
    const cfg = { id: `cfg-${st.seq.cfg++}`, version: b.version, weights: b.weights, parameters: b.parameters || {}, bands: b.bands || BANDS, min_coverage: Number(b.min_coverage ?? 0.5), is_active: !!b.activate, notes: b.notes || null, created_by: c.me.id, created_at: NOW() };
    st.configs.unshift(cfg); audit(c, "SCORING_CONFIG_CREATED", "scoring_config", cfg.id, { version: cfg.version });
    return ok(clone(cfg), 201);
  }],
  ["GET", /^\/benchmarks$/, (c) => { need(c, "risk.view_config"); return paged(clone(state().benchmarks.filter((x) => (!c.params.category || x.category === c.params.category) && (!c.params.district_id || x.district_id === c.params.district_id))), c.params, 25); }],
  ["POST", /^\/benchmarks$/, (c) => {
    need(c, "risk.manage_config");
    const b = c.body || {}, st = state();
    forced(b);
    if (!b.category || !b.unit_of_measure) throw invalid("Category and unit are required.");
    if (!(Number(b.unit_rate) > 0)) throw invalid("Unit rate must be greater than zero.", [{ loc: ["body", "unit_rate"], message: "Enter a positive rate." }]);
    const x = { id: `bm-${st.seq.bm++}`, category: b.category, unit_of_measure: b.unit_of_measure, district_id: b.district_id || null, specification_key: b.specification_key || null, reference_code: b.reference_code || null,
      unit_rate: Number(b.unit_rate).toFixed(2), valid_from: b.valid_from || null, valid_to: b.valid_to || null, source_label: b.source_label || "SYNTHETIC DEMO BENCHMARK", is_synthetic: true, created_at: NOW() };
    st.benchmarks.unshift(x); audit(c, "BENCHMARK_CREATED", "benchmark", x.id, {});
    return ok(clone(x), 201);
  }],
  ["GET", /^\/price-indices$/, (c) => { need(c, "risk.view_config"); return paged(clone(state().indices.filter((x) => (!c.params.index_name || x.index_name === c.params.index_name) && (!c.params.category || x.category === c.params.category))), c.params, 25); }],
  ["POST", /^\/price-indices$/, (c) => {
    need(c, "risk.manage_config");
    const b = c.body || {}, st = state();
    forced(b);
    if (!b.index_name || !b.category) throw invalid("Index name and category are required.");
    if (!(Number(b.index_value) > 0)) throw invalid("Index value must be greater than zero.", [{ loc: ["body", "index_value"], message: "Enter a positive value." }]);
    const x = { id: `pi-${st.seq.pi++}`, index_name: b.index_name, category: b.category, period_year: b.period_year, period_quarter: b.period_quarter, index_value: Number(b.index_value).toFixed(4),
      source_label: b.source_label || "SYNTHETIC DEMO INDEX", is_synthetic: true, created_at: NOW() };
    st.indices.unshift(x); audit(c, "PRICE_INDEX_CREATED", "price_index", x.id, {});
    return ok(clone(x), 201);
  }],

  ["GET", /^\/dashboard\/summary$/, (c) => { need(c, "dashboard.view"); return dashboard(c, c.params); }],
  ["GET", /^\/audit-events$/, (c) => {
    need(c, "audit.view");
    const q = c.params, scope = scopeDistricts(c.me);
    let ev = state().audit;
    if (c.role === "IMPLEMENTING_AGENCY") ev = ev.filter((e) => e.actor_user_id === c.me.id);
    else if (c.role !== "PLATFORM_ADMIN") ev = ev.filter((e) => scope.has(e.jurisdiction_id) || e.actor_user_id === c.me.id);
    ev = ev.filter((e) => (!q.action || e.action === q.action) && (!q.entity_type || e.entity_type === q.entity_type) && (!q.entity_id || e.entity_id === q.entity_id));
    return paged(clone(ev), q, 20);
  }],
  ["GET", /^\/ingestion$/, (c) => { need(c, "ingestion.upload"); return paged(state().batches.map((b) => batchPayload(b, false)), c.params, 20); }],
  ["POST", /^\/ingestion\/preview$/, (c) => ingestionPreview(c, c.rawData)],
  ["POST", /^\/ingestion\/([^/]+)\/confirm$/, (c, m) => ingestionConfirm(c, m[1], c.body)],
  ["GET", /^\/ingestion\/([^/]+)$/, (c, m) => { need(c, "ingestion.upload"); const b = state().batches.find((x) => x.id === m[1]); if (!b) throw notFound("Import batch"); return ok(batchPayload(b)); }],
];

const EXTRA = investigationRoutes({ state, ok, paged, need, ApiErr, invalid, conflict, notFound, visible, audit, clone, NOW, jname, scopeDistricts, latestAssessment, forced, queue, ME_BY_ROLE });
ROUTES.push(...EXTRA);
const PROG = progressRoutes({ state, ok, paged, need, ApiErr, invalid, conflict, notFound, visible, audit, NOW, jname, forced, project, agency });
ROUTES.push(...PROG);

// ---- axios adapter -------------------------------------------------------------------------------------------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function adapter(config) {
  const mode = getMockMode();
  await sleep(mode === "slow" ? 2500 : 140);
  if (config.signal?.aborted) throw new axios.CanceledError(null, config);
  const method = (config.method || "get").toUpperCase();
  const path = (config.url || "").replace(config.baseURL || "", "").split("?")[0];
  const role = getPreviewRole();
  let body = config.data;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { /* leave as string */ } }
  const ctx = { role, me: state().users.find((u) => u.id === ME_BY_ROLE[role].id) || ME_BY_ROLE[role], params: config.params || {}, body: body instanceof FormData ? null : body, rawData: body };
  let out;
  try {
    if (mode === "error" && method === "GET" && path !== "/auth/me") throw new ApiErr(500, "INTERNAL_ERROR", "Preview: simulated server error (?mock=error).");
    const route = ROUTES.find(([mth, re]) => mth === method && re.test(path));
    if (!route) {
      // eslint-disable-next-line no-console
      console.warn(`[ui-preview] no fixture for ${method} ${path}`);
      throw new ApiErr(404, "NOT_FOUND", `Preview: no mock fixture for ${method} ${path}.`);
    }
    out = await route[2](ctx, path.match(route[1]));
    if (mode === "empty" && method === "GET" && Array.isArray(out.body.data) && path !== "/auth/roles" && path !== "/jurisdictions" && path !== "/agencies" && path !== "/admin/users") {
      out = { status: 200, body: { data: [], meta: { ...out.body.meta, total: 0, page: 1 } } };
    }
  } catch (e) {
    if (!(e instanceof ApiErr)) throw e;
    out = { status: e.status, body: { error: { code: e.code, message: e.message, details: e.details, request_id: meta().request_id } } };
  }
  const payload = out.raw ? (config.responseType === "blob" ? out.raw : out.rawText ?? out.raw) : out.body;
  const response = { data: payload, status: out.status, statusText: String(out.status), headers: out.headers || {}, config, request: {} };
  if (out.status >= 400) {
    throw new axios.AxiosError(`Request failed with status code ${out.status}`, out.status >= 500 ? "ERR_BAD_RESPONSE" : "ERR_BAD_REQUEST", config, {}, response);
  }
  return response;
}

/** Drop-in for useApi() in preview mode. No Clerk, no network. */
export function useMockApi() {
  return useMemo(() => axios.create({ baseURL: "/api/v1", adapter }), []);
}
