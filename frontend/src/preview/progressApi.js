// Preview mock of the progress-verification endpoints (backend/app/features/project_management). Same envelopes, field names,
// status codes and error codes as the spec. SYNTHETIC data only. Called from mockApi.js with its shared helpers.
import { can } from "./rbac";

const TERMINAL = ["COMPLETED", "CANCELLED", "REJECTED"];
const DAY = 86400000;
const num = (v) => (v === "" || v == null ? NaN : Number(v));

export function progressRoutes(h) {
  const { state, ok, paged, need, ApiErr, invalid, conflict, notFound, visible, audit, NOW, jname, forced, project, agency } = h;
  const allUpdates = () => state().projects.flatMap((p) => p.progress_updates.map((u) => ({ p, u })));
  const userRef = (u) => (u ? { id: u.id, display_name: u.display_name } : null);

  const out = (u) => {
    const { _idx, ...rest } = u;
    return JSON.parse(JSON.stringify(rest));
  };
  const lastVerified = (p, u) => {
    const prev = p.progress_updates.filter((x) => x !== u && x.verification_status === "VERIFIED" && x.record_status === "ACTIVE")
      .sort((a, b) => String(b.verified_at || "").localeCompare(String(a.verified_at || "")))[0];
    return prev ? { value: prev.verified_physical_progress ?? prev.reported_physical_progress, at: prev.verified_at } : { value: null, at: null };
  };
  const queueItem = (p, u) => {
    const lv = lastVerified(p, u);
    return { ...out(u), age_days: Math.max(0, Math.floor((Date.now() - Date.parse(u.reported_at)) / DAY)), last_verified_physical_progress: lv.value, last_verified_at: lv.at,
      reporter_agency: p.implementing_agency_id ? agency(p.implementing_agency_id)?.name || null : null,
      project: { id: p.id, source_project_id: p.source_project_id, title: p.title, district_id: p.district_id, district_name: jname(p.district_id), project_status: p.project_status } };
  };

  // dashboard block for roles holding project.verify_progress (called from mockApi dashboard with the already-scoped project list)
  const counts = (ctx, scoped) => {
    if (!can(ctx.role, "project.verify_progress")) return {};
    const since = Date.now() - 30 * DAY;
    const r = { pending: 0, verified_30d: 0, rejected_30d: 0 };
    scoped.forEach((p) => p.progress_updates.forEach((u) => {
      if (u.record_status !== "ACTIVE") return;
      if (u.verification_status === "UNVERIFIED" && !TERMINAL.includes(p.project_status)) r.pending += 1;
      else if (u.verified_at && Date.parse(u.verified_at) >= since) {
        if (u.verification_status === "VERIFIED") r.verified_30d += 1;
        else if (u.verification_status === "REJECTED") r.rejected_30d += 1;
      }
    }));
    return r;
  };

  function verify(ctx, projectId, progressId) {
    need(ctx, "project.verify_progress");
    const p = project(ctx, projectId);                       // 404 when outside the verifier's district scope
    const b = ctx.body || {};
    forced(b);
    if (p.record_status !== "ACTIVE" || TERMINAL.includes(p.project_status)) throw conflict(`Progress cannot be verified for a project in status ${p.record_status !== "ACTIVE" ? "WITHDRAWN" : p.project_status}.`);
    const u = p.progress_updates.find((x) => x.id === progressId);
    if (!u) throw notFound("Progress update");
    if (u.reported_by_user_id === ctx.me.id) throw new ApiErr(403, "FORBIDDEN", "You cannot verify a progress update that you submitted yourself.");
    if (u.verification_status !== "UNVERIFIED") throw conflict(`This progress update has already been decided (${u.verification_status}).`);
    if (!["VERIFY", "REJECT"].includes(b.decision)) throw invalid("Request validation failed.", [{ loc: ["body", "decision"], field: "decision", message: "Input should be 'VERIFY' or 'REJECT'." }]);
    const note = typeof b.note === "string" ? b.note.trim() : "";
    if (note.length > 1000) throw invalid("Request validation failed.", [{ loc: ["body", "note"], field: "note", message: "String should have at most 1000 characters." }]);
    const reported = Number(u.reported_physical_progress);
    let verified = null;
    if (b.decision === "REJECT") {
      if (!note) throw invalid("A reason is required when rejecting a progress update.", [{ loc: ["body", "note"], field: "note", message: "Enter the reason for rejection." }]);
    } else {
      if (b.verified_physical_progress !== undefined && b.verified_physical_progress !== null && b.verified_physical_progress !== "") {
        const v = num(b.verified_physical_progress);
        if (Number.isNaN(v) || v < 0 || v > 100) throw invalid("Request validation failed.", [{ loc: ["body", "verified_physical_progress"], field: "verified_physical_progress", message: "Enter a value between 0 and 100." }]);
        verified = v;
      } else verified = reported;
      if (Math.abs(verified - reported) > 0.004 && !note) throw invalid("A note is required when the verified figure differs from the reported figure.", [{ loc: ["body", "note"], field: "note", message: "Explain why the verified value differs." }]);
    }
    u.verification_status = b.decision === "VERIFY" ? "VERIFIED" : "REJECTED";
    u.verified_physical_progress = verified == null ? null : verified.toFixed(2);
    u.verified_by_user_id = ctx.me.id; u.verified_by = userRef(ctx.me); u.verified_at = NOW(); u.verification_note = note || null;
    p.updated_at = NOW();                                       // stale-assessment notice fires
    audit(ctx, b.decision === "VERIFY" ? "PROJECT_PROGRESS_VERIFIED" : "PROJECT_PROGRESS_REJECTED", "project", p.id,
      { project_id: p.id, progress_id: u.id, reported: u.reported_physical_progress, verified: u.verified_physical_progress, note_present: !!note }, p.district_id);
    return ok(out(u));
  }

  return Object.assign([
    ["POST", /^\/projects\/([^/]+)\/progress-updates\/([^/]+)\/verify$/, (c, m) => verify(c, m[1], m[2])],
    ["GET", /^\/projects\/([^/]+)\/progress-updates$/, (c, m) => {
      need(c, "project.view_progress");
      const p = project(c, m[1]);
      const items = p.progress_updates.filter((u) => u.record_status === "ACTIVE")
        .sort((a, b) => String(b.progress_date).localeCompare(String(a.progress_date)) || String(b.reported_at).localeCompare(String(a.reported_at))).map(out);
      return paged(items, c.params, 100);
    }],
    ["GET", /^\/progress-updates$/, (c) => {
      need(c, "project.verify_progress");
      const q = c.params, status = q.status || "UNVERIFIED";
      if (!["UNVERIFIED", "VERIFIED", "REJECTED"].includes(status)) throw invalid("Request validation failed.", [{ loc: ["query", "status"], message: "Input should be UNVERIFIED, VERIFIED or REJECTED." }]);
      const rows = allUpdates().filter(({ p, u }) => p.record_status === "ACTIVE" && (status !== "UNVERIFIED" || !TERMINAL.includes(p.project_status)) && visible(c, p) && u.record_status === "ACTIVE" && u.verification_status === status
        && (!q.district_id || p.district_id === q.district_id));
      rows.sort((x, y) => String(x.u.reported_at).localeCompare(String(y.u.reported_at)) || x.p.source_project_id.localeCompare(y.p.source_project_id));
      return paged(rows.map(({ p, u }) => queueItem(p, u)), q, 20);
    }],
  ], { counts });
}
