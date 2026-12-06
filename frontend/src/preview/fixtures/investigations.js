// SYNTHETIC investigations + evidence seed (preview only). Nothing here is real; all text is fictional demo data.

// ---- small sync SHA-256 (real digest, no crypto.subtle needed so mock handlers stay synchronous) ----------------
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
export function sha256Hex(input) {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  const len = bytes.length, padded = new Uint8Array(((len + 9 + 63) >> 6) << 6);
  padded.set(bytes); padded[len] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 8, Math.floor((len * 8) / 4294967296)); dv.setUint32(padded.length - 4, (len * 8) >>> 0);
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  const rr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < padded.length; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rr(w[i - 15], 7) ^ rr(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = rr(w[i - 2], 17) ^ rr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    [a, b, c, d, e, f, g, h].forEach((v, i) => { H[i] = (H[i] + v) >>> 0; });
  }
  return [...H].map((x) => x.toString(16).padStart(8, "0")).join("");
}

// ---- minimal valid PDF (text only) for the report export -------------------------------------------------------
export function buildPdfBlob(lines) {
  const esc = (s) => s.replace(/[^\x20-\x7e]/g, "?").replace(/([()\\])/g, "\\$1");
  const wrapped = lines.flatMap((l) => (l.length <= 92 ? [l] : l.match(/.{1,92}(\s|$)/g) || [l]));
  const pages = []; for (let i = 0; i < wrapped.length; i += 50) pages.push(wrapped.slice(i, i + 50));
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  pages.forEach((pl, i) => {
    const stream = `BT /F1 9 Tf 40 800 Td 13 TL ${pl.map((l) => `(${esc(l)}) Tj T*`).join(" ")} ET`;
    objs.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${4 + i * 2} 0 R >>`);
  });
  // object numbering: 1 catalog, 2 pages, 3 font, then (content, page) pairs; fix page-object numbers accordingly
  let out = "%PDF-1.4\n"; const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([out], { type: "application/pdf" });
}

// ---- seed ------------------------------------------------------------------------------------------------------
const ts = (d) => `2026-${d}:00Z`;
const AUD = "usr-aud";
const ENC = (s) => new TextEncoder().encode(s);

// number = project fixture number (prj-00N), status, assigned?, opened, closed?, outcome
const SEEDS = [
  { n: 1, p: 3, title: "Cost and payment-progress review: Panchgangapur-Kondhapur link road", reason: "Payments released (85%) well ahead of reported physical progress (30%); unit cost also above the synthetic benchmark. Requires verification.", status: "UNDER_REVIEW", assigned: true, opened: "11-18T09:10" },
  { n: 2, p: 16, title: "Possible duplicate scope: Godavarwadi East road works", reason: "Scope overlaps with the nearby bypass widening project (potential anomaly). Requires verification of site measurements.", status: "ESCALATED", assigned: true, opened: "11-10T11:00" },
  { n: 3, p: 17, title: "Contractor concentration signal: Godavarwadi East bypass", reason: "Same contractor appears on several nearby sanctioned works. Risk signal only; ownership and bidding records not yet reviewed.", status: "OPEN", assigned: false, opened: "12-03T14:20" },
  { n: 4, p: 14, title: "Quantity not recorded: Madhavgad link road", reason: "Quantity is missing, so unit cost could not be assessed (low coverage). Records needed before any conclusion.", status: "ASSIGNED", assigned: true, opened: "12-01T10:05" },
  { n: 5, p: 1, title: "Progress verification: Shindewadi to Pimpalwadi link road", reason: "Reported progress (48%) not independently verified; payment ratio 45%. Awaiting site inspection report.", status: "AWAITING_INFORMATION", assigned: true, opened: "11-25T16:40" },
  { n: 6, p: 15, title: "Drinking water pipeline extension: cost outlier review", reason: "Estimated unit cost above the district benchmark band; potential anomaly requiring verification.", status: "CLOSED", assigned: true, opened: "10-02T09:00", closed: "11-12T15:30", outcome: "SUBSTANTIATED_CONCERN",
    rationale: "Measurement book and benchmark comparison show unit rate materially above the approved schedule without a documented variation order.", follow: "Refer the measurement book to the executive engineer for re-measurement; request variation order justification." },
  { n: 7, p: 6, title: "Handpump borewells: payment-progress gap", reason: "Payments at 90% vs progress 95% flagged by a withdrawn payment row; checked against the re-import.", status: "CLOSED", assigned: true, opened: "09-15T10:00", closed: "10-20T12:10", outcome: "NOT_SUBSTANTIATED",
    rationale: "The flagged payment was withdrawn on re-import; remaining payments are consistent with verified progress milestones.", follow: null },
  { n: 8, p: 9, title: "Solar streetlights Sangamapur: payment ahead of completion", reason: "Payments at 98% while progress report shows 70%. Requires verification of installation counts.", status: "CLOSED", assigned: true, opened: "10-22T13:15", closed: "11-30T10:45", outcome: "INSUFFICIENT_EVIDENCE",
    rationale: "Installation counts could not be reconciled: no inspection report or geotagged photographs were provided within the review window.", follow: "Re-open if the agency supplies the installation register." },
  { n: 9, p: 21, title: "Ambulance shed extension: progress record gaps", reason: "Late-stage progress entries are unverified and a work order is reference-only. Requires verification.", status: "UNDER_REVIEW", assigned: true, opened: "11-28T08:50" },
  { n: 10, p: 23, title: "Kharadwadi hill section road: cost per km", reason: "Hill-section cost may reflect terrain; comparison group is small, low confidence.", status: "CLOSED", assigned: true, opened: "09-01T09:30", closed: "10-05T17:00", outcome: "REFERRED_FOR_FURTHER_REVIEW",
    rationale: "Terrain adjustment cannot be assessed from available data; referred to the technical cell for a specialist opinion.", follow: "Technical cell to provide terrain-adjusted benchmark." },
];

const STATUS_PATH = ["OPEN", "ASSIGNED", "UNDER_REVIEW"];

function historyFor(s, id) {
  const rows = [{ from: null, to: "OPEN", reason: "Investigation opened", at: s.opened }];
  const t = (mins) => { const d = new Date(Date.parse(ts(s.opened.replace("T", "T")) ) + mins * 60000); return d.toISOString().slice(5, 16); };
  if (s.status === "OPEN") return rows.map((r) => ({ ...r }));
  rows.push({ from: "OPEN", to: "ASSIGNED", reason: "Reviewer assigned", at: t(30) });
  if (s.status === "ASSIGNED") return rows;
  rows.push({ from: "ASSIGNED", to: "UNDER_REVIEW", reason: "Review commenced", at: t(180) });
  if (s.status === "UNDER_REVIEW") return rows;
  if (s.status === "AWAITING_INFORMATION") { rows.push({ from: "UNDER_REVIEW", to: "AWAITING_INFORMATION", reason: "Site inspection report requested from the agency", at: t(3000) }); return rows; }
  if (s.status === "ESCALATED") { rows.push({ from: "UNDER_REVIEW", to: "ESCALATED", reason: "Overlap needs senior auditor decision", at: t(2800) }); return rows; }
  rows.push({ from: "UNDER_REVIEW", to: "CLOSED", reason: `Outcome recorded: ${s.outcome}`, at: s.closed.length > 10 ? s.closed : s.closed });
  return rows;
}

export function buildInvestigations(projects) {
  const invs = [], evidence = [];
  let evSeq = 1;
  const pById = (n) => projects.find((x) => x._n === n);
  SEEDS.forEach((s) => {
    const p = pById(s.p);
    const id = `inv_${String(s.n).padStart(4, "0")}synthetic`;
    const hist = historyFor(s, id).map((h, i) => ({
      id: `ish_${s.n}_${i + 1}`, investigation_id: id, from_status: h.from, to_status: h.to, changed_by_user_id: AUD, reason: h.reason, changed_at: ts(h.at.length === 11 ? h.at : `${h.at}`),
    }));
    const notes = hist.map((h, i) => ({
      id: `inn_${s.n}_s${i + 1}`, investigation_id: id, author_user_id: AUD, note_type: "SYSTEM_TRANSITION", created_at: h.changed_at, evidence_refs: [],
      note_text: h.from_status ? `Status changed ${h.from_status} → ${h.to_status}: ${h.reason}` : "Investigation opened",
    }));
    const inv = {
      id, project_id: p.id, risk_assessment_id: null, opened_by_user_id: AUD, assigned_reviewer_id: s.assigned ? AUD : null, title: s.title, reason_for_review: s.reason,
      investigation_status: s.status, outcome: s.outcome || null, decision_rationale: s.rationale || null, follow_up_actions: s.follow || null, is_synthetic: true,
      opened_at: ts(s.opened), closed_at: s.closed ? ts(s.closed) : null, updated_at: hist[hist.length - 1].changed_at, ai_brief_draft: null, _history: hist, _notes: notes, _n: s.n,
    };
    invs.push(inv);
  });

  const E = (o) => { const e = { id: `evd_${String(evSeq++).padStart(4, "0")}synthetic`, investigation_id: null, mime_type: null, file_size: null, sha256: null, storage_backend: "LOCAL", uploaded_by: AUD, version: 1,
    source_description: null, document_date: null, is_reference_only: false, last_verified_at: null, last_verify_status: null, is_synthetic: true, record_status: "ACTIVE", _bytes: null, ...o };
    if (e._bytes && !e._skipHash) { e.sha256 = e.sha256 || sha256Hex(e._bytes); e.file_size = e._bytes.length; }
    evidence.push(e); return e; };
  const inv = (n) => invs.find((i) => i._n === n);
  const pid = (n) => pById(n).id;
  const txt = (s) => ENC(s);

  // inv 1 (prj-003): reference-only, verified file, hash mismatch, never-verified file
  E({ project_id: pid(3), investigation_id: inv(1).id, document_type: "MEASUREMENT_BOOK", original_filename: "synthetic_measurement_book_p3.txt", mime_type: "text/plain", uploaded_at: ts("11-19T10:00"), source_description: "SYNTHETIC measurement book extract.", document_date: "2026-11-10",
    _bytes: txt("SYNTHETIC measurement book extract for SYN-PRJ-003.\nChainage 0-400 m: sub-base laid.\n"), last_verified_at: ts("11-19T10:05"), last_verify_status: "MATCH" });
  const orig = "SYNTHETIC site inspection summary (original).\nProgress observed: 30%.\n";
  E({ project_id: pid(3), investigation_id: inv(1).id, document_type: "INSPECTION_REPORT", original_filename: "synthetic_inspection_report_p3.txt", mime_type: "text/plain", uploaded_at: ts("11-20T15:30"), source_description: "SYNTHETIC inspection summary; stored copy differs from the recorded hash (demo of a mismatch).",
    sha256: sha256Hex(orig), file_size: orig.length, _bytes: txt("SYNTHETIC site inspection summary (ALTERED after upload).\nProgress observed: 55%.\n"), last_verified_at: ts("11-21T09:00"), last_verify_status: "MISMATCH" });
  E({ project_id: pid(3), investigation_id: inv(1).id, document_type: "PAYMENT_VOUCHER", original_filename: "synthetic_voucher_register_p3.csv", mime_type: "text/csv", uploaded_at: ts("11-22T12:00"),
    _bytes: txt("voucher,amount,date\nSYN-INV-301,2000000,2026-05-10\nSYN-INV-302,2000000,2026-08-12\n") });
  E({ project_id: pid(3), document_type: "WORK_ORDER", original_filename: "synthetic_work_order_3.pdf", uploaded_at: ts("03-05T10:00"), is_reference_only: true, source_description: "Reference-only record imported with the workbook; no file stored.", document_date: "2026-03-05" });
  E({ project_id: pid(3), document_type: "SANCTION_ORDER", original_filename: "synthetic_sanction_order_3.pdf", uploaded_at: ts("02-20T10:00"), is_reference_only: true, source_description: "Reference-only record; no file stored.", document_date: "2026-02-20" });
  // inv 2 (prj-016)
  E({ project_id: pid(16), investigation_id: inv(2).id, document_type: "SITE_MAP", original_filename: "synthetic_site_overlap_note.txt", mime_type: "text/plain", uploaded_at: ts("11-11T09:15"), _bytes: txt("SYNTHETIC overlap note: chainage 1.2-2.0 km appears in both SYN-PRJ-016 and SYN-PRJ-017.\n"), last_verified_at: ts("11-11T09:20"), last_verify_status: "MATCH" });
  E({ project_id: pid(16), document_type: "WORK_ORDER", original_filename: "synthetic_work_order_16.pdf", uploaded_at: ts("03-01T10:00"), is_reference_only: true, source_description: "Reference-only record; no file stored." });
  // stored file whose object is missing (MISSING case)
  E({ project_id: pid(17), investigation_id: inv(3).id, document_type: "CONTRACT_AGREEMENT", original_filename: "synthetic_contract_17.txt", mime_type: "text/plain", uploaded_at: ts("12-03T15:00"), sha256: sha256Hex("SYNTHETIC contract placeholder"), file_size: 30, _bytes: null, source_description: "Stored object intentionally missing (demo of a MISSING check)." });
  // inv 5, 6, 9 and project-level docs
  E({ project_id: pid(1), investigation_id: inv(5).id, document_type: "INFORMATION_REQUEST", original_filename: "synthetic_site_inspection_request_p1.txt", mime_type: "text/plain", uploaded_at: ts("11-26T10:30"), _bytes: txt("SYNTHETIC request to the agency for a site inspection report.\n") });
  E({ project_id: pid(1), document_type: "SANCTION_ORDER", original_filename: "synthetic_sanction_order_1.pdf", uploaded_at: ts("02-20T10:00"), is_reference_only: true, source_description: "Reference-only record; no file stored." });
  E({ project_id: pid(15), investigation_id: inv(6).id, document_type: "MEASUREMENT_BOOK", original_filename: "synthetic_measurement_book_p15.txt", mime_type: "text/plain", uploaded_at: ts("10-20T11:00"), _bytes: txt("SYNTHETIC measurement book for SYN-PRJ-015: pipeline laid 2.1 km of 4 km.\n"), last_verified_at: ts("10-20T11:02"), last_verify_status: "MATCH" });
  E({ project_id: pid(15), investigation_id: inv(6).id, document_type: "BENCHMARK_COMPARISON", original_filename: "synthetic_benchmark_comparison_p15.csv", mime_type: "text/csv", uploaded_at: ts("10-28T14:00"), _bytes: txt("item,unit_rate,benchmark\npipeline,2300000,1900000\n"), last_verified_at: ts("10-28T14:01"), last_verify_status: "MATCH" });
  E({ project_id: pid(21), investigation_id: inv(9).id, document_type: "PROGRESS_PHOTOS", original_filename: "synthetic_photo_log_p21.txt", mime_type: "text/plain", uploaded_at: ts("12-01T09:00"), _bytes: txt("SYNTHETIC photo log: 3 entries, no geotags.\n") });
  E({ project_id: pid(21), document_type: "WORK_ORDER", original_filename: "synthetic_work_order_21.pdf", uploaded_at: ts("12-01T10:00"), is_reference_only: true, source_description: "Reference-only record; no file stored." });
  E({ project_id: pid(9), investigation_id: inv(8).id, document_type: "INSPECTION_REPORT", original_filename: "synthetic_inspection_p9.txt", mime_type: "text/plain", uploaded_at: ts("11-05T10:00"), is_reference_only: false, _bytes: txt("SYNTHETIC inspection placeholder, no installation counts.\n"), last_verified_at: ts("11-05T10:01"), last_verify_status: "MATCH" });

  // notes (author = auditor); some cite evidence
  const ev = (type, projNum) => evidence.find((e) => e.document_type === type && e.project_id === pid(projNum));
  const addNote = (n, type, text, at, refs = []) => inv(n)._notes.push({ id: `inn_${n}_${inv(n)._notes.length + 1}`, investigation_id: inv(n).id, author_user_id: AUD, note_type: type, note_text: text, evidence_refs: refs.map((e) => e.id), created_at: ts(at) });
  addNote(1, "REVIEW_NOTE", "SYNTHETIC note: payment ratio is 85% against 30% reported progress. Measurement book supports the lower figure.", "11-19T10:20", [ev("MEASUREMENT_BOOK", 3)]);
  addNote(1, "REVIEW_NOTE", "Stored inspection summary fails its integrity check; requesting the original from the agency before relying on it.", "11-21T09:10", [ev("INSPECTION_REPORT", 3)]);
  addNote(2, "ESCALATION_NOTE", "Overlap of roughly 0.8 km between the two works; escalating for a senior decision on whether a joint measurement is warranted.", "11-12T12:00", [ev("SITE_MAP", 16)]);
  addNote(5, "INFORMATION_REQUEST", "Please provide the dated site inspection report for the Shindewadi stretch.", "11-26T10:35", [ev("INFORMATION_REQUEST", 1)]);
  addNote(6, "REVIEW_NOTE", "Unit rate exceeds benchmark by roughly 20% with no variation order on file.", "10-28T14:10", [ev("BENCHMARK_COMPARISON", 15)]);
  addNote(9, "REVIEW_NOTE", "Photo log has no geotags; progress cannot be independently confirmed yet.", "12-01T09:10", [ev("PROGRESS_PHOTOS", 21)]);
  addNote(4, "REVIEW_NOTE", "Awaiting quantity data from the agency before the unit-cost check can run.", "12-01T11:00");

  invs.forEach((i) => { i._notes.sort((a, b) => a.created_at.localeCompare(b.created_at)); });
  return { invs, evidence, seq: { inv: 20, evd: evSeq, note: 100, hist: 100 } };
}
export { STATUS_PATH };
