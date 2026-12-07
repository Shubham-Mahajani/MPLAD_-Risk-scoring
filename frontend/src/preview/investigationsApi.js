// Preview mock of the investigation / evidence / AI-brief / reporting / audit-verify endpoints.
// Mirrors backend/app/features/{investigation,evidence_management,investigator_agent,reporting,ledger}: same envelopes,
// field names, status codes and error codes. SYNTHETIC data only. Called from mockApi.js with its shared helpers.
import { buildInvestigations, buildPdfBlob, sha256Hex } from "./fixtures/investigations";
import { can } from "./rbac";
import { seedVersions } from "./fixtures/versions";

const TRANSITIONS = {
  OPEN: ["ASSIGNED"], ASSIGNED: ["UNDER_REVIEW"], UNDER_REVIEW: ["AWAITING_INFORMATION", "ESCALATED"],
  AWAITING_INFORMATION: ["UNDER_REVIEW"], ESCALATED: ["UNDER_REVIEW"], CLOSED: [],
};
const STATUSES = ["OPEN", "ASSIGNED", "UNDER_REVIEW", "AWAITING_INFORMATION", "ESCALATED", "CLOSED"];
const OUTCOMES = ["SUBSTANTIATED_CONCERN", "NOT_SUBSTANTIATED", "INSUFFICIENT_EVIDENCE", "REFERRED_FOR_FURTHER_REVIEW", "CLOSED_ADMINISTRATIVELY"];
const NOTE_TYPES = ["REVIEW_NOTE", "INFORMATION_REQUEST", "INFORMATION_RESPONSE", "ESCALATION_NOTE"];
const LABEL = "AI DRAFT \u2014 not a finding; requires human verification";
const DISCLAIMER = "Synthetic demonstration data. Risk scores indicate review priority only; they are not probabilities and do not establish wrongdoing. Any AI content is a draft requiring human verification. Conclusions are the reviewer's alone.";
const INTEGRITY_NOTE = "Byte equality only; this does not prove the document is truthful or authentic.";
const CHAIN_NOTE = "A valid chain detects in-chain edits, deletions and reordering; it does not stop a full rewrite by a privileged administrator.";
const MAX_UPLOAD = 10 * 1024 * 1024;
const EXT_MIME = { ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".csv": "text/csv", ".txt": "text/plain" };
const ACCEPTED = { ".pdf": ["application/pdf"], ".png": ["image/png"], ".jpg": ["image/jpeg", "image/pjpeg"], ".jpeg": ["image/jpeg", "image/pjpeg"], ".xlsx": [EXT_MIME[".xlsx"], "application/zip"], ".csv": ["text/csv", "application/vnd.ms-excel", "text/plain"], ".txt": ["text/plain"] };
const MAGIC = { ".pdf": [[0x25, 0x50, 0x44, 0x46, 0x2d]], ".png": [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]], ".jpg": [[0xff, 0xd8, 0xff]], ".jpeg": [[0xff, 0xd8, 0xff]], ".xlsx": [[0x50, 0x4b, 0x03, 0x04]] };
const PROJECT_SUMMARY = ["id", "source_project_id", "title", "category", "district_id", "project_status", "sanctioned_amount", "sanctioned_at", "sanctioned_by_user_id", "feasibility_notes", "sanction_notes", "implementing_agency_id", "version", "is_synthetic", "updated_at"];
const EVIDENCE_FIELDS = ["id", "project_id", "investigation_id", "document_type", "original_filename", "mime_type", "file_size", "sha256", "storage_backend", "uploaded_by", "uploaded_at", "version", "source_description", "document_date", "is_reference_only", "last_verified_at", "last_verify_status", "is_synthetic", "document_group_id", "is_current", "supersedes_id", "change_note"];

export function investigationRoutes(h) {
  const { state, ok, paged, need, ApiErr, invalid, conflict, notFound, visible, audit, clone, NOW, jname, scopeDistricts, latestAssessment, forced, queue, ME_BY_ROLE } = h;
  const nid = (prefix) => `${prefix}_${Math.random().toString(16).slice(2, 12)}${Date.now().toString(16)}`;

  const store = () => {
    const st = state();
    if (!st.inv) { st.inv = buildInvestigations(st.projects); seedVersions(st.inv.evidence, (n) => st.projects.find((x) => x._n === n).id); st.inv.invs.forEach((i) => { if (i._n === 2 || i._n === 6) i.ai_brief_draft = brief(st, i, ME_BY_ROLE.DISTRICT_AUDITOR, "2026-11-12T10:00:00.000Z"); }); }
    return st.inv;
  };
  const proj = (st, id) => st.projects.find((p) => p.id === id);
  const userById = (id) => state().users.find((u) => u.id === id);
  const userRef = (u) => (u ? { id: u.id, display_name: u.display_name, email: u.email } : null);
  const invVisible = (ctx, i) => { const p = proj(state(), i.project_id); return !!p && p.record_status === "ACTIVE" && visible(ctx, p); };
  const getInv = (ctx, id) => { const i = store().invs.find((x) => x.id === id); if (!i || !invVisible(ctx, i)) throw notFound("Investigation"); return i; };
  const groupOf = (e) => store().evidence.filter((x) => x.document_group_id === e.document_group_id && x.record_status === "ACTIVE");
  const evDict = (e) => ({ ...Object.fromEntries(EVIDENCE_FIELDS.map((k) => [k, e[k] ?? null])), version_count: groupOf(e).length, hash_algorithm: "SHA-256", has_file: !e.is_reference_only && (!!e._bytes || e.sha256 != null) });
  const evVisible = (ctx, e) => { const p = proj(state(), e.project_id); return e.record_status === "ACTIVE" && !!p && p.record_status === "ACTIVE" && visible(ctx, p) && (can(ctx.role, "investigation.view") || !e.investigation_id); };
  const getEv = (ctx, id) => { const e = store().evidence.find((x) => x.id === id); if (!e || !evVisible(ctx, e)) throw notFound("Evidence"); return e; };
  const invDict = (i) => {
    const p = proj(state(), i.project_id);
    const d = Object.fromEntries(["id", "project_id", "risk_assessment_id", "opened_by_user_id", "assigned_reviewer_id", "title", "reason_for_review", "investigation_status", "outcome", "decision_rationale", "follow_up_actions", "is_synthetic", "opened_at", "closed_at", "updated_at"].map((k) => [k, i[k] ?? null]));
    d.project = { ...Object.fromEntries(PROJECT_SUMMARY.map((k) => [k, p[k] ?? null])), district_name: jname(p.district_id) };
    d.assigned_reviewer = userRef(userById(i.assigned_reviewer_id));
    return d;
  };
  const allowed = (i) => (TRANSITIONS[i.investigation_status] || []).slice().sort().concat(i.investigation_status !== "CLOSED" ? ["CLOSED"] : []);
  const noteOut = (n) => ({ ...n, author: userRef(userById(n.author_user_id)) });
  const evForInv = (ctx, i) => store().evidence.filter((e) => e.is_current && evVisible(ctx, e) && (e.investigation_id === i.id || (e.project_id === i.project_id && !e.investigation_id)))
    .sort((a, b) => a.uploaded_at.localeCompare(b.uploaded_at)).map(evDict);
  const detail = (ctx, i) => ({
    ...invDict(i), ai_brief_draft: i.ai_brief_draft, notes: i._notes.map(noteOut), status_history: i._history.map((x) => ({ ...x })),
    evidence: evForInv(ctx, i), risk_assessment: clone(latestAssessment(i.project_id)), allowed_transitions: allowed(i),
  });
  const auditFor = (ctx, action, type, id, meta, projectId) => audit(ctx, action, type, id, meta, projectId ? proj(state(), projectId).district_id : null);
  const log = (ctx, i, frm, to, reason) => {
    const st = store();
    i._history.push({ id: `ish_${i._n}_${st.seq.hist++}`, investigation_id: i.id, from_status: frm, to_status: to, changed_by_user_id: ctx.me.id, reason, changed_at: NOW() });
    i._notes.push({ id: `inn_${i._n}_${st.seq.note++}`, investigation_id: i.id, author_user_id: ctx.me.id, note_type: "SYSTEM_TRANSITION", created_at: NOW(), evidence_refs: [],
      note_text: frm ? `Status changed ${frm} \u2192 ${to}${reason ? `: ${reason}` : ""}` : "Investigation opened" });
  };
  const transition = (ctx, i, to, reason) => { const frm = i.investigation_status; i.investigation_status = to; i.updated_at = NOW(); log(ctx, i, frm, to, reason); };
  const notClosed = (i) => { if (i.investigation_status === "CLOSED") throw conflict("This investigation is closed."); };
  const checkReviewer = (rid, p) => {
    const r = userById(rid);
    if (!r || !r.is_active || r.role !== "DISTRICT_AUDITOR" || !scopeDistricts(r).has(p.district_id)) {
      throw invalid("Reviewer must be an active District Auditor with scope over the project's district.", [{ field: "assigned_reviewer_id", message: "Invalid reviewer." }]);
    }
  };
  const str = (v) => (typeof v === "string" ? v : "");
  const minLen = (v, n, field) => { if (str(v).trim().length < n) throw invalid("Request validation failed.", [{ loc: ["body", field], field, message: `String should have at least ${n} characters.` }]); };

  // ---- AI brief (deterministic, grounded in the supplied mock records, clearly synthetic) -------------------------
  function brief(st, i, user, generatedAt) {
    const p = proj(st, i.project_id), a = latestAssessment(i.project_id);
    const evs = st.inv.evidence.filter((e) => e.record_status === "ACTIVE" && e.is_current && (e.investigation_id === i.id || (e.project_id === i.project_id && !e.investigation_id)));
    const dets = a ? a.detectors : [];
    const gaps = [
      ...(a ? (a.data_completeness?.missing || []).map((m) => `Missing information: ${m.replace(/_/g, " ")} is not recorded for this project.`) : ["Missing information: no risk assessment is available for this project."]),
      ...dets.filter((d) => !d.available).map((d) => `Missing information: ${d.detector_type} could not be assessed (${d.reason})`),
      ...evs.filter((e) => e.is_reference_only).map((e) => `Missing information: evidence ${e.id} (${e.document_type}) is reference-only; the file has not been uploaded.`),
      ...evs.filter((e) => e.last_verify_status === "MISMATCH" || e.last_verify_status === "MISSING").map((e) => `Missing information: evidence ${e.id} failed its integrity check (${e.last_verify_status}); its content cannot be relied on.`),
    ];
    const cited = [i.id, p.id, p.source_project_id, ...(a ? [a.id] : []), ...evs.map((e) => e.id), ...i._notes.filter((n) => n.note_type !== "SYSTEM_TRANSITION").map((n) => n.id)];
    const avail = dets.filter((d) => d.available);
    const ctxJson = JSON.stringify({ inv: i.id, status: i.investigation_status, ra: a?.id, ev: evs.map((e) => [e.id, e.sha256, e.last_verify_status]), notes: i._notes.length });
    return {
      label: LABEL, generated_at: generatedAt || NOW(), generated_by_user_id: user.id, model: "preview-mock-synthetic (no real model was called)", input_hash: sha256Hex(ctxJson),
      summary: `SYNTHETIC PREVIEW DRAFT. The records for ${p.source_project_id} (${p.title}) show a risk assessment ${a ? `${a.id} with band ${a.risk_band}${a.overall_risk_score != null ? ` (score ${a.overall_risk_score}, coverage ${Math.round(a.coverage_score * 100)}%)` : " (insufficient data, low coverage)"}` : "that is unavailable"}. ${avail.length ? `${avail.length} of ${dets.length} detectors produced a result.` : "No detector produced a result."} ${evs.length} evidence record(s) are linked; ${evs.filter((e) => e.is_reference_only).length} are reference-only. This text only restates supplied records and is not a finding.`,
      detector_explanations: dets.map((d) => ({ detector_type: d.detector_type, explanation: d.available ? `Normalised score ${d.normalised_score} (${d.severity}, confidence ${d.confidence}): ${d.reason}` : `Unavailable: ${d.reason}` })),
      evidence_ids: [...new Set(cited)], gaps,
      verification_questions: [
        "Which dated records support the physical progress figure reported to date?",
        ...(avail.some((d) => d.detector_type === "COST_OUTLIER") ? ["Is there a documented basis (specification, terrain, variation order) for the unit cost relative to the benchmark?"] : []),
        ...(evs.some((e) => e.last_verify_status === "MISMATCH") ? ["Can the originating agency supply an unaltered copy of the document that failed its integrity check?"] : []),
        "Are there any records not yet uploaded that could resolve the gaps listed above?",
      ],
      removed_citations: [],
    };
  }

  // ---- report ------------------------------------------------------------------------------------------------------
  function missing(a, evs) {
    const out = [];
    if (a) { (a.data_completeness?.missing || []).forEach((m) => out.push(`Data completeness: ${m}`)); (a.limitations || []).forEach((x) => out.push(`Detector limitation \u2014 ${x}`)); } else out.push("No risk assessment is available for this project.");
    evs.filter((e) => !e.has_file).forEach((e) => out.push(`Evidence ${e.id} (${e.document_type}) is reference-only; the file has not been uploaded.`));
    evs.filter((e) => ["MISMATCH", "MISSING"].includes(e.last_verify_status)).forEach((e) => out.push(`Evidence ${e.id} failed its last integrity check (${e.last_verify_status}).`));
    return out;
  }
  function report(ctx, i) {
    const d = detail(ctx, i), ra = d.risk_assessment;
    return {
      case_reference: d.id, generated_at: NOW(), project: d.project, reason_for_review: d.reason_for_review, detector_calculations: ra ? ra.detectors : [], risk_assessment: ra,
      evidence_examined: d.evidence, missing_information: missing(ra, d.evidence), reviewer_observations: d.notes.filter((n) => n.note_type !== "SYSTEM_TRANSITION"), ai_draft: d.ai_brief_draft,
      human_conclusion: { outcome: d.outcome, decision_rationale: d.decision_rationale, follow_up_actions: d.follow_up_actions }, reviewer: d.assigned_reviewer,
      timestamps: { opened_at: d.opened_at, closed_at: d.closed_at }, status_history: d.status_history, disclaimer: DISCLAIMER,
    };
  }
  function pdfLines(r) {
    const p = r.project, hc = r.human_conclusion, ra = r.risk_assessment;
    return [`Investigation report ${r.case_reference}`, `Generated ${r.generated_at}`, r.disclaimer, "", "1. Project details", `${p.source_project_id} - ${p.title}`, `District: ${p.district_name} | Category: ${p.category} | Status: ${p.project_status}`,
      "", "2. Reason for review", r.reason_for_review, "", "3. Detector calculations", ...(ra ? [`Assessment ${ra.id}: score ${ra.overall_risk_score}, band ${ra.risk_band}, coverage ${ra.coverage_score}`] : []),
      ...r.detector_calculations.map((x) => `- ${x.detector_type}: score ${x.normalised_score} (${x.severity}) - ${x.reason}`), "", "4. Evidence examined",
      ...r.evidence_examined.map((e) => `- ${e.id} ${e.document_type} '${e.original_filename}' SHA-256 ${e.sha256 || "n/a"} [${e.has_file ? "file stored" : "reference only"}; last check ${e.last_verify_status || "never"}]`),
      "", "5. Missing information", ...(r.missing_information.length ? r.missing_information.map((m) => `- ${m}`) : ["None identified."]), "", "6. Reviewer observations",
      ...r.reviewer_observations.map((n) => `- [${n.note_type}] ${n.created_at}: ${n.note_text}`), "", "7. AI draft (not a finding)", ...(r.ai_draft ? [r.ai_draft.label, r.ai_draft.summary] : ["No AI draft generated."]),
      "", "8. Human conclusion", `Outcome: ${hc.outcome || "not yet recorded"}`, `Rationale: ${hc.decision_rationale || "-"}`, "", "9. Follow-up", hc.follow_up_actions || "None recorded.",
      "", "10. Reviewer", r.reviewer?.email || "Unassigned", "", "11. Timestamps and status history", `Opened ${r.timestamps.opened_at} | Closed ${r.timestamps.closed_at || "-"}`,
      ...r.status_history.map((x) => `- ${x.changed_at}: ${x.from_status || "-"} -> ${x.to_status} (${x.reason || ""})`)];
  }
  const csvCell = (v) => { const s = v == null ? "" : String(v); const t = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  function riskQueueCsv(ctx, q) {
    const cols = ["source_project_id", "title", "district_name", "category", "risk_band", "overall_risk_score", "coverage_score", "status", "scoring_config_version", "triggered_signals", "assessed_at", "is_synthetic"];
    const lines = [`# ${DISCLAIMER}`, cols.join(",")];
    let page = 1, total = 0;
    for (;;) {
      const res = queue(ctx, { risk_band: q.risk_band, district_id: q.district_id, page, page_size: 100 });
      res.body.data.forEach((a) => { const p = a.project; lines.push([csvCell(p.source_project_id), csvCell(p.title), csvCell(p.district_name), csvCell(p.category), a.risk_band, a.overall_risk_score ?? "", a.coverage_score, a.status, csvCell(a.scoring_config_version), a.triggered_signals.join(";"), a.assessed_at, String(p.is_synthetic)].join(",")); });
      total += res.body.data.length;
      if (!res.body.data.length || total >= res.body.meta.total) break;
      page += 1;
    }
    return { text: lines.join("\r\n") + "\r\n", rows: total };
  }

  // ---- evidence ----------------------------------------------------------------------------------------------------
  const extOf = (name) => { const n = String(name || "").split(/[\\/]/).pop(); return n.includes(".") ? `.${n.split(".").pop().toLowerCase()}` : ""; };
  async function uploadEvidence(ctx) {
    need(ctx, "evidence.upload");
    const fd = ctx.rawData;
    if (!(fd instanceof FormData)) throw invalid("Request validation failed.", [{ loc: ["body", "file"], message: "Field required." }]);
    const file = fd.get("file");
    if (!file || typeof file === "string") throw invalid("Request validation failed.", [{ loc: ["body", "file"], message: "Field required." }]);
    const documentType = String(fd.get("document_type") || "").trim();
    if (documentType.length < 2) throw invalid("Request validation failed.", [{ loc: ["body", "document_type"], message: "String should have at least 2 characters." }]);
    const projectId = fd.get("project_id") || null, investigationId = fd.get("investigation_id") || null;
    const data = new Uint8Array(await file.arrayBuffer());
    if (data.length > MAX_UPLOAD) throw new ApiErr(413, "FILE_TOO_LARGE", "The file exceeds the 10 MB limit.");
    if (!projectId && !investigationId) throw invalid("Provide project_id or investigation_id.");
    let inv = null;
    if (investigationId) {
      if (!can(ctx.role, "investigation.view")) throw notFound("Investigation");
      inv = getInv(ctx, investigationId);
      if (projectId && projectId !== inv.project_id) throw invalid("investigation_id belongs to a different project.");
    }
    const p = proj(state(), projectId || inv.project_id);
    if (!p || p.record_status !== "ACTIVE" || !visible(ctx, p)) throw notFound("Project");
    const ext = extOf(file.name);
    if (!EXT_MIME[ext]) throw new ApiErr(422, "UNSUPPORTED_FILE_TYPE", "Allowed types: PDF, PNG, JPG/JPEG, XLSX, CSV, TXT.");
    if (!data.length) throw invalid("The uploaded file is empty.");
    const mime = String(file.type || "").split(";")[0].trim().toLowerCase();
    if (mime && mime !== "application/octet-stream" && !ACCEPTED[ext].includes(mime)) throw new ApiErr(422, "UNSUPPORTED_FILE_TYPE", `Declared content type ${mime} does not match ${ext}.`);
    if (MAGIC[ext] && !MAGIC[ext].some((m) => m.every((b, k) => data[k] === b))) throw new ApiErr(422, "UNSUPPORTED_FILE_TYPE", `File content does not match the ${ext} format.`);
    if ([".csv", ".txt"].includes(ext) && data.slice(0, 4096).includes(0)) throw new ApiErr(422, "UNSUPPORTED_FILE_TYPE", "Text files must not contain binary content.");
    const st = store(), digest = sha256Hex(data);
    const e = { id: nid("evd"), project_id: p.id, investigation_id: inv ? inv.id : null, document_type: documentType, original_filename: String(file.name).split(/[\\/]/).pop().slice(0, 500), mime_type: EXT_MIME[ext],
      file_size: data.length, sha256: digest, storage_backend: "LOCAL", uploaded_by: ctx.me.id, uploaded_at: NOW(), version: 1, source_description: fd.get("source_description") || null, document_date: fd.get("document_date") || null,
      is_reference_only: false, last_verified_at: null, last_verify_status: null, is_synthetic: true, record_status: "ACTIVE", _bytes: data };
    st.evidence.push(e);
    audit(ctx, "EVIDENCE_UPLOADED", "evidence", e.id, { project_id: p.id, investigation_id: e.investigation_id, sha256: digest, file_size: data.length, mime_type: e.mime_type, original_filename: e.original_filename, storage_backend: "LOCAL" }, p.district_id);
    return ok(evDict(e), 201);
  }

  async function uploadVersion(ctx, id) {
    need(ctx, "evidence.upload");
    const target = getEv(ctx, id);                       // 404 when not visible (IA on case evidence, out of scope)
    const st = store();
    const cur = st.evidence.find((x) => x.document_group_id === target.document_group_id && x.is_current && x.record_status === "ACTIVE") || target;
    const fd = ctx.rawData;
    if (!(fd instanceof FormData)) throw invalid("Request validation failed.", [{ loc: ["body", "file"], message: "Field required." }]);
    const note = fd.get("change_note");
    forced({ change_note: typeof note === "string" ? note : "" });
    const inv = cur.investigation_id ? st.invs.find((i) => i.id === cur.investigation_id) : null;
    if (inv && inv.investigation_status === "CLOSED") throw conflict("This investigation is closed; evidence cannot be changed.");
    const file = fd.get("file");
    if (!file || typeof file === "string") throw invalid("Request validation failed.", [{ loc: ["body", "file"], message: "Field required." }]);
    const changeNote = typeof note === "string" ? note.trim() : "";
    if (changeNote.length > 500) throw invalid("Request validation failed.", [{ loc: ["body", "change_note"], message: "String should have at most 500 characters." }]);
    const data = new Uint8Array(await file.arrayBuffer());
    if (data.length > MAX_UPLOAD) throw new ApiErr(413, "FILE_TOO_LARGE", "The file exceeds the 10 MB limit.");
    const ext = extOf(file.name);
    if (!EXT_MIME[ext]) throw new ApiErr(422, "UNSUPPORTED_FILE_TYPE", "Allowed types: PDF, PNG, JPG/JPEG, XLSX, CSV, TXT.");
    if (!data.length) throw invalid("The uploaded file is empty.");
    const mime = String(file.type || "").split(";")[0].trim().toLowerCase();
    if (mime && mime !== "application/octet-stream" && !ACCEPTED[ext].includes(mime)) throw new ApiErr(422, "UNSUPPORTED_FILE_TYPE", `Declared content type ${mime} does not match ${ext}.`);
    if (MAGIC[ext] && !MAGIC[ext].some((mg) => mg.every((b, k) => data[k] === b))) throw new ApiErr(422, "UNSUPPORTED_FILE_TYPE", `File content does not match the ${ext} format.`);
    if ([".csv", ".txt"].includes(ext) && data.slice(0, 4096).includes(0)) throw new ApiErr(422, "UNSUPPORTED_FILE_TYPE", "Text files must not contain binary content.");
    const digest = sha256Hex(data);
    if (cur.sha256 && !cur.is_reference_only && cur.sha256 === digest) throw conflict("The uploaded file is identical to the current version.");
    const maxV = Math.max(...st.evidence.filter((x) => x.document_group_id === cur.document_group_id).map((x) => x.version));
    const e = { id: nid("evd"), project_id: cur.project_id, investigation_id: cur.investigation_id, document_type: cur.document_type, original_filename: String(file.name).split(/[\\/]/).pop().slice(0, 500), mime_type: EXT_MIME[ext],
      file_size: data.length, sha256: digest, storage_backend: "LOCAL", uploaded_by: ctx.me.id, uploaded_at: NOW(), version: maxV + 1, source_description: cur.source_description, document_date: cur.document_date,
      is_reference_only: false, last_verified_at: null, last_verify_status: null, is_synthetic: true, record_status: "ACTIVE", _bytes: data,
      document_group_id: cur.document_group_id, is_current: true, supersedes_id: cur.id, change_note: changeNote || null };
    cur.is_current = false;
    st.evidence.push(e);
    audit(ctx, "EVIDENCE_VERSION_UPLOADED", "evidence", e.id, { group_id: e.document_group_id, from_version: cur.version, to_version: e.version, sha256_prev: cur.sha256 ?? null, sha256_new: digest, change_note: e.change_note }, proj(state(), e.project_id).district_id);
    return ok(evDict(e), 201);
  }

  // ---- audit chain verify ------------------------------------------------------------------------------------------
  function tamperRequested(params) {
    try {
      const q = new URLSearchParams(window.location.search);
      return params?.mock === "tampered" || q.get("mock") === "tampered" || q.get("tamper") === "1" || sessionStorage.getItem("mplads.preview.tamper") === "1";
    } catch { return false; }
  }

  const routes = [
    ["GET", /^\/investigations$/, (c) => {
      need(c, "investigation.view");
      const q = c.params;
      if (q.investigation_status && !STATUSES.includes(q.investigation_status)) throw invalid("Request validation failed.", [{ loc: ["query", "investigation_status"], message: "Input should be a valid status." }]);
      const items = store().invs.filter((i) => invVisible(c, i) && (!q.investigation_status || i.investigation_status === q.investigation_status) && (!q.project_id || i.project_id === q.project_id)
        && (!q.assigned_reviewer_id || i.assigned_reviewer_id === q.assigned_reviewer_id)).sort((a, b) => b.opened_at.localeCompare(a.opened_at));
      return paged(items.map(invDict), q);
    }],
    ["POST", /^\/investigations$/, (c) => {
      need(c, "investigation.create");
      const b = c.body || {};
      forced(b); minLen(b.title, 3, "title"); minLen(b.reason_for_review, 3, "reason_for_review");
      if (!b.project_id) throw invalid("Request validation failed.", [{ loc: ["body", "project_id"], message: "Field required." }]);
      const p = proj(state(), b.project_id);
      if (!p || p.record_status !== "ACTIVE" || !visible(c, p)) throw notFound("Project");
      if (b.risk_assessment_id) {
        const ra = state().assessments.find((x) => x.id === b.risk_assessment_id);
        if (!ra || ra.project_id !== p.id) throw invalid("Risk assessment does not belong to this project.", [{ field: "risk_assessment_id", message: "Not found for project." }]);
      }
      if (b.assigned_reviewer_id) checkReviewer(b.assigned_reviewer_id, p);
      const st = store();
      const i = { id: nid("inv"), project_id: p.id, risk_assessment_id: b.risk_assessment_id || null, opened_by_user_id: c.me.id, assigned_reviewer_id: b.assigned_reviewer_id || null, title: b.title.trim(),
        reason_for_review: b.reason_for_review.trim(), investigation_status: "OPEN", outcome: null, decision_rationale: null, follow_up_actions: null, is_synthetic: true, opened_at: NOW(), closed_at: null, updated_at: NOW(),
        ai_brief_draft: null, _history: [], _notes: [], _n: st.seq.inv++ };
      st.invs.unshift(i);
      log(c, i, null, "OPEN", "Investigation opened");
      if (b.assigned_reviewer_id) transition(c, i, "ASSIGNED", "Reviewer assigned at opening");
      auditFor(c, "INVESTIGATION_CREATED", "investigation", i.id, { project_id: p.id, status: i.investigation_status, risk_assessment_id: i.risk_assessment_id, assigned_reviewer_id: i.assigned_reviewer_id }, p.id);
      return ok(invDict(i), 201);
    }],
    ["GET", /^\/investigations\/([^/]+)$/, (c, m) => { need(c, "investigation.view"); return ok(detail(c, getInv(c, m[1]))); }],
    ["PATCH", /^\/investigations\/([^/]+)\/assign$/, (c, m) => {
      need(c, "investigation.manage");
      const b = c.body || {};
      forced(b);
      if (!b.assigned_reviewer_id) throw invalid("Request validation failed.", [{ loc: ["body", "assigned_reviewer_id"], message: "Field required." }]);
      const i = getInv(c, m[1]); notClosed(i);
      const p = proj(state(), i.project_id);
      checkReviewer(b.assigned_reviewer_id, p);
      const previous = i.assigned_reviewer_id;
      i.assigned_reviewer_id = b.assigned_reviewer_id; i.updated_at = NOW();
      if (i.investigation_status === "OPEN") transition(c, i, "ASSIGNED", b.reason || "Reviewer assigned");
      else i._notes.push({ id: `inn_${i._n}_${store().seq.note++}`, investigation_id: i.id, author_user_id: c.me.id, note_type: "SYSTEM_TRANSITION", created_at: NOW(), evidence_refs: [], note_text: `Reviewer reassigned${b.reason ? `: ${b.reason}` : ""}` });
      auditFor(c, "INVESTIGATION_ASSIGNED", "investigation", i.id, { project_id: i.project_id, assigned_reviewer_id: i.assigned_reviewer_id, previous_reviewer_id: previous, reason: b.reason || null }, i.project_id);
      return ok(invDict(i));
    }],
    ["PATCH", /^\/investigations\/([^/]+)\/status$/, (c, m) => {
      need(c, "investigation.manage");
      const b = c.body || {};
      forced(b);
      if (!STATUSES.includes(b.to_status)) throw invalid("Request validation failed.", [{ loc: ["body", "to_status"], message: "Input should be a valid investigation status." }]);
      minLen(b.reason, 3, "reason");
      const i = getInv(c, m[1]), frm = i.investigation_status;
      notClosed(i);
      if (b.to_status === "CLOSED") throw conflict("Close an investigation by recording its outcome.", [{ allowed: allowed(i) }]);
      if (!TRANSITIONS[frm].includes(b.to_status)) throw conflict(`Cannot move an investigation from ${frm} to ${b.to_status}.`, [{ allowed: allowed(i) }]);
      if (b.to_status === "ASSIGNED" && !i.assigned_reviewer_id) throw invalid("Assign a reviewer before moving to ASSIGNED.");
      transition(c, i, b.to_status, b.reason.trim());
      auditFor(c, "INVESTIGATION_STATUS_CHANGED", "investigation", i.id, { project_id: i.project_id, from: frm, to: b.to_status, reason: b.reason.trim() }, i.project_id);
      return ok(invDict(i));
    }],
    ["POST", /^\/investigations\/([^/]+)\/notes$/, (c, m) => {
      need(c, "investigation.note");
      const b = c.body || {};
      forced(b);
      if (!NOTE_TYPES.includes(b.note_type)) throw invalid("Request validation failed.", [{ loc: ["body", "note_type"], message: `Input should be one of ${NOTE_TYPES.join(", ")}.` }]);
      if (!str(b.note_text).length || b.note_text.length > 10000) throw invalid("Request validation failed.", [{ loc: ["body", "note_text"], message: "String should have between 1 and 10000 characters." }]);
      const i = getInv(c, m[1]); notClosed(i);
      const refs = [...new Set(b.evidence_refs || [])];
      const known = new Set(store().evidence.filter((e) => evVisible(c, e)).map((e) => e.id));
      const unknown = refs.filter((r) => !known.has(r));
      if (unknown.length) throw invalid("Some evidence references are not permitted evidence.", [{ field: "evidence_refs", message: `Unknown evidence: ${unknown.sort().join(", ")}` }]);
      const n = { id: nid("inn"), investigation_id: i.id, author_user_id: c.me.id, note_type: b.note_type, note_text: b.note_text.trim(), evidence_refs: refs, created_at: NOW() };
      i._notes.push(n); i.updated_at = NOW();
      auditFor(c, "INVESTIGATION_NOTE_ADDED", "investigation", i.id, { project_id: i.project_id, note_id: n.id, note_type: n.note_type, evidence_refs: refs }, i.project_id);
      return ok(noteOut(n), 201);
    }],
    ["POST", /^\/investigations\/([^/]+)\/outcome$/, (c, m) => {
      need(c, "investigation.outcome");
      const b = c.body || {};
      forced(b);
      if (!OUTCOMES.includes(b.outcome)) throw invalid("Request validation failed.", [{ loc: ["body", "outcome"], message: `Input should be one of ${OUTCOMES.join(", ")}.` }]);
      if (str(b.decision_rationale).length < 10) throw invalid("Request validation failed.", [{ loc: ["body", "decision_rationale"], field: "decision_rationale", message: "String should have at least 10 characters." }]);
      const i = getInv(c, m[1]), frm = i.investigation_status;
      if (frm === "CLOSED") throw conflict("An outcome has already been recorded; the case is closed.");
      const rationale = b.decision_rationale.trim();
      if (rationale.length < 10) throw invalid("Decision rationale is required (at least 10 characters).", [{ field: "decision_rationale", message: "Too short." }]);
      i.outcome = b.outcome; i.decision_rationale = rationale; i.follow_up_actions = str(b.follow_up_actions).trim() || null; i.closed_at = NOW();
      transition(c, i, "CLOSED", `Outcome recorded: ${b.outcome}`);
      auditFor(c, "INVESTIGATION_OUTCOME_RECORDED", "investigation", i.id, { project_id: i.project_id, from: frm, outcome: b.outcome, decision_rationale: rationale, follow_up_actions: i.follow_up_actions }, i.project_id);
      return ok(invDict(i));
    }],
    ["POST", /^\/investigations\/([^/]+)\/ai-brief$/, (c, m) => {
      need(c, "ai.brief");
      const i = getInv(c, m[1]);
      forced(c.body || {});
      const bf = brief(state(), i, c.me);
      store(); i.ai_brief_draft = bf;
      auditFor(c, "AI_BRIEF_GENERATED", "investigation", i.id, { model: bf.model, input_hash: bf.input_hash, cited: bf.evidence_ids, removed_citations: [] }, i.project_id);
      return ok(clone(bf), 201);
    }],

    ["GET", /^\/evidence$/, (c) => {
      need(c, "evidence.view");
      const q = c.params;
      const history = q.include_history === true || String(q.include_history).toLowerCase() === "true";
      const items = store().evidence.filter((e) => evVisible(c, e) && (history || e.is_current) && (!q.project_id || e.project_id === q.project_id) && (!q.investigation_id || e.investigation_id === q.investigation_id))
        .sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at));
      return paged(items.map(evDict), q);
    }],
    ["POST", /^\/evidence$/, (c) => uploadEvidence(c)],
    ["POST", /^\/evidence\/([^/]+)\/versions$/, (c, m) => uploadVersion(c, m[1])],
    ["GET", /^\/evidence\/([^/]+)\/versions$/, (c, m) => {
      need(c, "evidence.view");
      const e = getEv(c, m[1]);
      const rows = groupOf(e).sort((a, b) => b.version - a.version).map((v) => {
        const u = userById(v.uploaded_by);
        return { id: v.id, version: v.version, is_current: !!v.is_current, sha256: v.sha256 ?? null, file_size: v.file_size ?? null, mime_type: v.mime_type ?? null, original_filename: v.original_filename,
          uploaded_by: u ? { id: u.id, display_name: u.display_name } : (v.uploaded_by ? { id: v.uploaded_by, display_name: null } : null), uploaded_at: v.uploaded_at, change_note: v.change_note ?? null,
          last_verify_status: v.last_verify_status ?? null, last_verified_at: v.last_verified_at ?? null, is_reference_only: !!v.is_reference_only };
      });
      return ok(rows);
    }],
    ["GET", /^\/evidence\/([^/]+)\/download$/, (c, m) => {
      need(c, "evidence.view");
      const e = getEv(c, m[1]);
      if (e.is_reference_only || (!e._bytes && e.sha256 == null)) throw invalid("This record is reference-only; no file has been uploaded.");
      if (!e._bytes) throw notFound("The stored file");
      const p = proj(state(), e.project_id);
      audit(c, "EVIDENCE_DOWNLOADED", "evidence", e.id, { sha256: e.sha256 }, p.district_id);
      const ascii = e.original_filename.replace(/[^\x20-\x7e]|["\\;]/g, "_") || "evidence";
      return { status: 200, body: { data: null, meta: {} }, raw: new Blob([e._bytes], { type: "application/octet-stream" }),
        headers: { "content-disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(e.original_filename)}`, "x-content-sha256": e.sha256 || "", "x-content-type-options": "nosniff", "cache-control": "no-store", "content-type": "application/octet-stream" } };
    }],
    ["POST", /^\/evidence\/([^/]+)\/verify$/, (c, m) => {
      need(c, "evidence.verify");
      const e = getEv(c, m[1]);
      const bytes = !e.is_reference_only && (e._bytes || null);
      const computed = bytes ? sha256Hex(bytes) : null;
      const status = computed == null ? "MISSING" : computed === e.sha256 ? "MATCH" : "MISMATCH";
      e.last_verified_at = NOW(); e.last_verify_status = status;
      audit(c, "EVIDENCE_HASH_VERIFIED", "evidence", e.id, { status, recorded_sha256: e.sha256, computed_sha256: computed }, proj(state(), e.project_id).district_id);
      return ok({ evidence_id: e.id, status, recorded_sha256: e.sha256, computed_sha256: computed, verified_at: e.last_verified_at, note: INTEGRITY_NOTE });
    }],

    ["GET", /^\/reports\/investigations\/([^/]+)$/, (c, m) => {
      need(c, "report.export");
      const fmt = c.params.format || "json";
      if (!["json", "pdf"].includes(fmt)) throw invalid("Request validation failed.", [{ loc: ["query", "format"], message: "String should match pattern '^(json|pdf)$'." }]);
      const i = getInv(c, m[1]), r = report(c, i);
      audit(c, "REPORT_EXPORTED", "report", i.id, { report: "investigation", format: fmt }, proj(state(), i.project_id).district_id);
      if (fmt === "pdf") {
        return { status: 200, body: { data: null, meta: {} }, raw: buildPdfBlob(pdfLines(r)), headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="investigation-${i.id}.pdf"`, "cache-control": "no-store" } };
      }
      return ok(r);
    }],
    ["GET", /^\/reports\/risk-queue\.csv$/, (c) => {
      need(c, "report.export");
      const { text, rows } = riskQueueCsv(c, c.params);
      audit(c, "REPORT_EXPORTED", "report", null, { report: "risk_queue_csv", rows, risk_band: c.params.risk_band || null, district_id: c.params.district_id || null });
      return { status: 200, body: { data: null, meta: {} }, rawText: text, raw: new Blob([text], { type: "text/csv; charset=utf-8" }),
        headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="risk-queue.csv"', "cache-control": "no-store" } };
    }],

    ["GET", /^\/audit-events\/verify$/, (c) => {
      need(c, "audit.verify");
      const asc = state().audit.slice().sort((a, b) => a.sequence - b.sequence);
      let result;
      if (tamperRequested(c.params) && asc.length > 12) {
        const k = Math.min(asc.length - 1, Math.max(8, Math.floor(asc.length / 3)));
        result = { valid: false, checked_events: k + 1, first_broken_event_id: asc[k].id, first_broken_at: asc[k].occurred_at, verified_at: NOW(), note: CHAIN_NOTE };
      } else result = { valid: true, checked_events: asc.length, first_broken_event_id: null, first_broken_at: null, verified_at: NOW(), note: CHAIN_NOTE };
      audit(c, "AUDIT_CHAIN_VERIFIED", "audit_chain", null, { valid: result.valid, checked_events: result.checked_events, first_broken_event_id: result.first_broken_event_id }, null);
      return ok(result);
    }],
  ];
  // Project detail documents: overlay the CURRENT evidence version (id, file facts, version, version_count) on matching project-level documents.
  routes.docOverlay = (p, docs) => docs.map((d) => {
    const cur = store().evidence.find((e) => e.project_id === p.id && !e.investigation_id && e.is_current && e.record_status === "ACTIVE" && e.document_type === d.document_type);
    return cur ? { ...d, id: cur.id, original_filename: cur.original_filename, sha256: cur.sha256 ?? null, is_reference_only: !!cur.is_reference_only, document_group_id: cur.document_group_id, is_current: true, version: cur.version, version_count: groupOf(cur).length }
      : { ...d, document_group_id: d.id, is_current: true, version: d.version || 1, version_count: 1 };
  });
  routes.counts = (ctx) => {
    if (!can(ctx.role, "investigation.view")) return {};
    const out = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    store().invs.forEach((i) => { if (invVisible(ctx, i)) out[i.investigation_status] += 1; });
    return out;
  };
  return routes;
}
