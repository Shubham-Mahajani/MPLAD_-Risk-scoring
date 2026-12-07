// SYNTHETIC evidence-version seed (preview only). Backfills document_group_id / is_current / supersedes_id / change_note
// on every evidence row, then adds older, immutable versions for three documents:
//  - prj-003 WORK_ORDER: reference-only v1 -> real file v2 -> revised v3 (with change note)   [project-level group]
//  - prj-003 MEASUREMENT_BOOK: v1 -> v2 -> v3 (current = the seeded row)                      [case-evidence group, inv 1]
//  - prj-015 BENCHMARK_COMPARISON: v1 -> v2 -> v3 (current = the seeded row)                  [case-evidence group, inv 6]
import { sha256Hex } from "./investigations";

const ENC = (s) => new TextEncoder().encode(s);
const ts = (d) => `2026-${d}:00Z`;

export function seedVersions(evidence, pid) {
  evidence.forEach((e) => { e.document_group_id = e.id; e.is_current = true; e.supersedes_id = null; e.change_note = null; });
  const find = (type, n, inv) => evidence.find((e) => e.document_type === type && e.project_id === pid(n) && (inv ? !!e.investigation_id : !e.investigation_id));
  let seq = 1;
  const row = (base, o) => {
    const e = { ...base, id: `evd_v${String(seq++).padStart(3, "0")}synthetic`, record_status: "ACTIVE", is_synthetic: true, storage_backend: "LOCAL", last_verified_at: null, last_verify_status: null, _bytes: null, ...o };
    if (e._bytes) { e.sha256 = sha256Hex(e._bytes); e.file_size = e._bytes.length; e.mime_type = e.mime_type || "text/plain"; e.is_reference_only = false; }
    evidence.push(e); return e;
  };
  const chain = (rows, current) => {
    // rows: older versions oldest first (already created); current: the row that stays current
    const all = [...rows, current];
    const gid = all[0].id;
    all.forEach((r, i) => { r.document_group_id = gid; r.version = i + 1; r.is_current = r === current; r.supersedes_id = i ? all[i - 1].id : null; });
  };

  // 1) reference-only upgraded to a real file, then revised
  const wo = find("WORK_ORDER", 3, false);
  if (wo) {
    const base = { project_id: wo.project_id, investigation_id: null, document_type: wo.document_type, source_description: wo.source_description, document_date: wo.document_date, uploaded_by: "usr-da" };
    const v1 = Object.assign(wo, { is_reference_only: true, change_note: null });
    const v2 = row(base, { original_filename: "synthetic_work_order_3_signed.txt", uploaded_at: ts("05-12T10:30"), uploaded_by: "usr-ia", change_note: "Signed copy of the work order uploaded; replaces the reference-only entry.",
      _bytes: ENC("SYNTHETIC work order for SYN-PRJ-003 (signed copy).\nScope: resurfacing 2.5 km.\nValue: 13500000\n"), last_verified_at: ts("05-12T10:31"), last_verify_status: "MATCH" });
    const v3 = row(base, { original_filename: "synthetic_work_order_3_rev2.txt", uploaded_at: ts("09-02T14:10"), uploaded_by: "usr-ia", change_note: "Revised completion date after the monsoon extension was approved.",
      _bytes: ENC("SYNTHETIC work order for SYN-PRJ-003 (revision 2).\nScope: resurfacing 2.5 km.\nValue: 13500000\nCompletion: 2026-12-31 (extended)\n") });
    v1.uploaded_at = ts("03-05T10:00");
    chain([v1, v2], v3);
  }

  // 2) case-evidence group (investigation-linked): current = seeded row
  const mb = find("MEASUREMENT_BOOK", 3, true);
  if (mb) {
    const base = { project_id: mb.project_id, investigation_id: mb.investigation_id, document_type: mb.document_type, source_description: mb.source_description, document_date: mb.document_date, uploaded_by: mb.uploaded_by };
    const v1 = row(base, { original_filename: "synthetic_measurement_book_p3_draft.txt", uploaded_at: ts("11-18T16:00"), _bytes: ENC("SYNTHETIC measurement book (draft) for SYN-PRJ-003.\nChainage 0-200 m only.\n"), last_verified_at: ts("11-18T16:02"), last_verify_status: "MATCH" });
    const v2 = row(base, { original_filename: "synthetic_measurement_book_p3_v2.txt", uploaded_at: ts("11-19T08:30"), change_note: "Added chainage 200-400 m after the agency supplied the second page.", _bytes: ENC("SYNTHETIC measurement book for SYN-PRJ-003.\nChainage 0-400 m: sub-base laid (partial).\n"), last_verified_at: ts("11-19T08:32"), last_verify_status: "MATCH" });
    mb.change_note = "Final extract with signed measurements for the full 400 m stretch.";
    chain([v1, v2], mb);
  }

  // 3) another case-evidence group
  const bc = find("BENCHMARK_COMPARISON", 15, true);
  if (bc) {
    const base = { project_id: bc.project_id, investigation_id: bc.investigation_id, document_type: bc.document_type, source_description: bc.source_description, document_date: bc.document_date, uploaded_by: bc.uploaded_by };
    const v1 = row(base, { original_filename: "synthetic_benchmark_comparison_p15_v1.csv", mime_type: "text/csv", uploaded_at: ts("10-24T10:00"), _bytes: ENC("item,unit_rate,benchmark\npipeline,2300000,2000000\n"), last_verified_at: ts("10-24T10:01"), last_verify_status: "MATCH" });
    const v2 = row(base, { original_filename: "synthetic_benchmark_comparison_p15_v2.csv", mime_type: "text/csv", uploaded_at: ts("10-26T12:00"), change_note: "Benchmark corrected to the current district schedule.", _bytes: ENC("item,unit_rate,benchmark\npipeline,2300000,1950000\n"), last_verified_at: ts("10-26T12:01"), last_verify_status: "MATCH" });
    chain([v1, v2], bc);
  }
}
