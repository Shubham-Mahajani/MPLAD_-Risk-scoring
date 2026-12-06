// SYNTHETIC project register (60 fictional MPLADS-style projects) with payments, progress, documents, assignments.
import { agency } from "./people";
import { EXTRA_ROWS } from "./world";

const D1 = "jur-d-panchgangapur", D2 = "jur-d-godavarwadi", D3 = "jur-d-malnadpur";
export const CONTRACTORS = [
  { id: "ctr-1", source_contractor_id: "SYN-CTR-001", name: "Sahyadri Infra Works (synthetic)" },
  { id: "ctr-2", source_contractor_id: "SYN-CTR-002", name: "Shivneri Constructions (synthetic)" },
  { id: "ctr-3", source_contractor_id: "SYN-CTR-003", name: "Mauli Solar Systems (synthetic)" },
  { id: "ctr-4", source_contractor_id: "SYN-CTR-004", name: "Bhima Civil Contractors (synthetic)" },
];

// n, title, category, unit, qty, estimated, sanctioned, status, district, agency#, start, end, location, payRatio, progress%, contractor, opts
/* eslint-disable */
const ROWS = [
  [1, "Village link road, Shindewadi to Pimpalwadi", "Roads", "km", 3.2, 7200000, 7400000, "IN_PROGRESS", D1, 1, "2026-02-10", "2027-01-31", "Shindewadi", 0.45, 48, 1],
  [2, "Solar streetlights, Panchgangapur Block Haat", "Energy", "nos", 40, 1300000, 1400000, "COMPLETED", D1, 2, "2025-08-04", "2025-12-20", "Panchgangapur Haat", 1, 100, 3],
  [3, "Road resurfacing, Panchgangapur-Kondhapur link", "Roads", "km", 2.5, 12900000, 13500000, "IN_PROGRESS", D1, 1, "2026-03-15", "2026-12-31", "Kondhapur", 0.85, 30, 2],
  [4, "Community hall, Ward 7", "Community Halls", "sqm", 220, 4400000, 4600000, "SANCTIONED", D1, null, "2027-01-15", "2027-09-30", "Ward 7, Panchgangapur", 0, 0, 1],
  [5, "Primary school additional classrooms", "Education", "nos", 6, 5400000, 5500000, "AGENCY_ASSIGNED", D1, 1, "2026-12-01", "2027-06-30", "ZP Primary School, Sangamapur", 0.2, 0, 4],
  [6, "Handpump borewells, tribal hamlets", "Drinking Water", "nos", 25, 2500000, 2500000, "UNDER_VERIFICATION", D1, 1, "2025-10-01", "2026-04-30", "Tribal hamlets, Panchgangapur East", 0.9, 95, 4],
  [7, "Primary health sub-centre building", "Health", "nos", 1, 6500000, null, "RECOMMENDED", D1, null, null, null, "Ambegad", 0, 0, 1],
  [8, "Roadside drain, market stretch", "Roads", "km", 1.8, 3100000, null, "UNDER_FEASIBILITY_REVIEW", D1, null, null, null, "Panchgangapur Market", 0, 0, 1],
  [9, "Solar streetlights, Sangamapur panchayat", "Energy", "nos", 60, 3800000, 3900000, "COMPLETION_REPORTED", D1, 2, "2026-04-01", "2026-10-31", "Sangamapur", 0.98, 70, 3],
  [10, "Culvert repair, Pimpalwadi drain", "Roads", "km", 0.4, 900000, 950000, "ON_HOLD", D1, 1, "2026-05-01", "2026-09-30", "Pimpalwadi", 0.3, 25, 1],
  [11, "Boundary wall, community ground", "Community Halls", "sqm", 400, 2600000, null, "REJECTED", D1, null, null, null, "Shindewadi Ground", 0, 0, 1],
  [12, "Village pond renovation", "Drinking Water", "nos", 1, 1500000, 1500000, "CANCELLED", D1, 1, "2026-01-10", "2026-06-30", "Pimpalwadi Pond", 0.1, 5, 4],
  [13, "Link road, Nandgaon (withdrawn on re-import)", "Roads", "km", 1.5, 3500000, 3600000, "IN_PROGRESS", D1, 1, "2026-06-01", "2027-02-28", "Nandgaon", 0.4, 38, 1, { withdrawn: true }],
  [14, "Link road, Madhavgad (quantity not recorded)", "Roads", "km", null, 5000000, 5200000, "IN_PROGRESS", D1, 1, "2026-07-01", "2027-03-31", "Madhavgad", 0.3, 22, 2],
  [15, "Drinking water pipeline extension", "Drinking Water", "km", 4, 9200000, 9600000, "IN_PROGRESS", D2, 3, "2026-02-01", "2026-12-15", "Godavarwadi West", 0.55, 52, 1],
  [16, "Village road, Godavarwadi East", "Roads", "km", 4.1, 9600000, 9800000, "IN_PROGRESS", D2, 4, "2026-03-01", "2026-12-31", "Godavarwadi East", 0.6, 55, 2],
  [17, "Road widening, Godavarwadi East bypass", "Roads", "km", 3.9, 9300000, 9500000, "IN_PROGRESS", D2, 4, "2026-04-01", "2027-01-31", "Godavarwadi East", 0.62, 40, 2],
  [18, "Solar streetlights, Godavari ghat", "Energy", "nos", 50, 1550000, 1600000, "COMPLETED", D2, 4, "2025-07-01", "2025-11-30", "Godavari ghat", 1, 100, 3],
  [19, "Overhead water tank, Ward 3", "Drinking Water", "nos", 3, 7800000, 8000000, "SANCTIONED", D2, null, "2027-02-01", "2027-10-31", "Ward 3, Godavarwadi", 0, 0, 1],
  [20, "Secondary school classrooms", "Education", "nos", 4, 3600000, 3700000, "IN_PROGRESS", D2, 3, "2026-05-15", "2027-01-15", "ZP Secondary School, Kaveri", 0.4, 42, 4],
  [21, "Ambulance shed and ward extension", "Health", "nos", 2, 4200000, 4300000, "UNDER_VERIFICATION", D2, 4, "2025-12-01", "2026-08-31", "CHC Godavarwadi", 0.9, 90, 4],
  [22, "Community hall, Godavari Nagar", "Community Halls", "sqm", 180, 3600000, 3700000, "COMPLETED", D2, 3, "2025-06-01", "2026-02-28", "Godavari Nagar", 1, 100, 1],
  [23, "Village road, Kharadwadi hill section", "Roads", "km", 1.2, 4300000, 4400000, "IN_PROGRESS", D2, 4, "2026-06-15", "2027-03-31", "Kharadwadi", 0.35, 33, 4],
  [24, "Village library and reading room", "Education", "nos", 1, 2100000, null, "RECOMMENDED", D2, null, null, null, "Godavari Nagar", 0, 0, 1],
  [25, "Solar streetlights, Malnadpur bazaar", "Energy", "nos", 30, 980000, 1000000, "IN_PROGRESS", D3, 5, "2026-06-01", "2026-12-31", "Malnadpur bazaar", 0.5, 45, 3],
  [26, "Link road, Dhamnegaon", "Roads", "km", 2.2, 5200000, 5300000, "AGENCY_ASSIGNED", D3, 5, "2026-12-15", "2027-08-31", "Dhamnegaon", 0, 0, 2],
  [27, "Handpumps, Malnadpur block", "Drinking Water", "nos", 18, 1800000, 1800000, "COMPLETED", D3, 5, "2025-09-01", "2026-01-31", "Malnadpur block", 1, 100, 4],
  [28, "Community hall, Dhamnegaon", "Community Halls", "sqm", 150, 3000000, 3100000, "SANCTIONED", D3, null, "2027-03-01", "2027-11-30", "Dhamnegaon", 0, 0, 1],
  [29, "Primary health centre repair", "Health", "nos", 1, 2800000, null, "UNDER_FEASIBILITY_REVIEW", D3, null, null, null, "Malnadpur", 0, 0, 1],
  [30, "Approach road to ghat", "Roads", "km", 0.8, 2000000, null, "RECOMMENDED", D3, null, null, null, "Malnadpur ghat", 0, 0, 1],
];
/* eslint-enable */
ROWS.push(...EXTRA_ROWS);

const pid = (n) => `prj-${String(n).padStart(3, "0")}`;
const money = (v) => (v == null ? null : Number(v).toFixed(2));
const STAGES = ["Mobilisation advance", "Running bill 1", "Running bill 2", "Running bill 3", "Final bill"];
const MILESTONES = ["Site handed over", "Foundation / sub-base complete", "Main structure 50%", "Finishing works", "Completion reported"];

function lerpDate(start, end, f) {
  const a = Date.parse(start), b = Date.parse(end || "2026-12-01");
  return new Date(Math.min(a + (b - a) * f, Date.parse("2026-12-04"))).toISOString().slice(0, 10);
}

function build(row) {
  const [n, title, category, unit, qty, est, sanc, status, did, agyN, start, end, location, payRatio, prog, ctr, opts = {}] = row;
  const id = pid(n);
  const agy = agyN ? agency(`agy-${agyN}`) : null;
  const sanctioned = sanc != null && !["RECOMMENDED", "UNDER_FEASIBILITY_REVIEW", "REJECTED"].includes(status);
  const p = {
    id, record_status: opts.withdrawn ? "WITHDRAWN" : "ACTIVE", version: 1 + (n % 4), source_namespace: "WORKBOOK",
    source_project_id: `SYN-PRJ-${String(n).padStart(3, "0")}`, title, category, district_id: did, location_name: location,
    sanctioned_amount: sanctioned ? money(sanc) : null, estimated_amount: money(est), quantity: qty == null ? null : Number(qty).toFixed(2),
    unit_of_measure: unit, project_status: status, implementing_agency_id: agy ? agy.id : null,
    start_date: start, expected_end_date: end, is_synthetic: true, created_at: `2026-0${1 + (n % 8)}-1${n % 9}T09:30:00Z`,
    description: `SYNTHETIC record. ${title}, ${location}. Created for UI preview; not a real project.`,
    latitude: (22.1 + n * 0.013).toFixed(6), longitude: (78.4 + n * 0.017).toFixed(6),
    specifications: { source: "synthetic", scope: category },
    recommended_at: `2026-0${1 + (n % 8)}-0${1 + (n % 8)}T08:00:00Z`,
    sanctioned_at: sanctioned ? `${(start || "2026-01-01").slice(0, 4)}-01-20T10:00:00Z` : null,
    ingestion_batch_id: n <= 14 ? "bat-0002" : n <= 24 ? "bat-0001" : null, source_row_reference: n <= 24 ? `Projects!${n + 1}` : null,
    original_values: {}, updated_at: "2026-11-20T12:00:00Z",
    feasibility_notes: ["UNDER_FEASIBILITY_REVIEW", "RECOMMENDED"].includes(status) ? null : "Site inspected; technically feasible (synthetic note).",
    sanction_notes: sanctioned ? "Sanctioned within MPLADS ceiling (synthetic note)." : status === "REJECTED" ? "Duplicate of an existing asset (synthetic note)." : null,
    sanctioned_by_user_id: sanctioned ? "usr-da" : null,
    // preview-only internals (stripped from API output)
    _n: n, _prevStatus: status === "ON_HOLD" ? "IN_PROGRESS" : null, _ctr: ctr,
  };
  p.assignments = agy ? [{
    id: `asg-${n}`, implementing_agency_id: agy.id, assigned_by_user_id: "usr-da", assigned_at: "2026-03-01T10:00:00Z", effective_from: start,
    effective_to: null, assignment_status: "ACTIVE", reason: "Capacity and jurisdiction match (synthetic).", implementing_agency_name: agy.name,
  }] : [];
  if (n === 3) p.assignments.push({
    id: "asg-3b", implementing_agency_id: "agy-2", assigned_by_user_id: "usr-da", assigned_at: "2026-02-01T10:00:00Z", effective_from: "2026-02-01",
    effective_to: "2026-03-10", assignment_status: "ENDED", reason: "Reassigned after capacity review (synthetic).", implementing_agency_name: agency("agy-2").name,
  });
  const total = sanctioned ? sanc * payRatio : 0;
  const k = payRatio >= 1 ? 4 : payRatio > 0.7 ? 3 : payRatio > 0.3 ? 2 : payRatio > 0 ? 1 : 0;
  const c = CONTRACTORS.find((x) => x.id === `ctr-${ctr}`);
  p.payments = Array.from({ length: k }, (_, i) => ({
    id: `pay-${n}-${i + 1}`, source_payment_id: `SYN-PAY-${n}-${i + 1}`, amount: money(total / k), payment_date: lerpDate(start, end, (i + 1) / (k + 1)),
    payment_stage: STAGES[i === k - 1 && payRatio >= 1 ? 4 : i], invoice_reference: `SYN-INV-${n}0${i + 1}`, description: "Synthetic stage payment.",
    ingestion_batch_id: "bat-0002", source_row_reference: `Payments!${n + i}`, is_synthetic: true, record_status: "ACTIVE", version: 1, contractor: c,
  }));
  if (n === 6) p.payments.push({ ...p.payments[0], id: "pay-6-x", source_payment_id: "SYN-PAY-6-X", record_status: "WITHDRAWN", description: "Withdrawn on re-import (synthetic).", payment_date: "2026-03-03" });
  const pk = prog > 75 ? 4 : prog > 35 ? 3 : prog > 10 ? 2 : prog > 0 ? 1 : 0;
  p.progress_updates = Array.from({ length: pk }, (_, i) => ({
    id: `prg-${n}-${i + 1}`, source_progress_id: `SYN-PRG-${n}-${i + 1}`,
    reported_physical_progress: ((prog * (i + 1)) / pk).toFixed(2), progress_date: lerpDate(start, end, (i + 1) / (pk + 1.5)),
    milestone: MILESTONES[i], verification_status: i < pk - 1 || prog === 100 ? "VERIFIED" : "UNVERIFIED",
    ingestion_batch_id: "bat-0002", source_row_reference: `Progress!${n + i}`, record_status: "ACTIVE", version: 1,
  }));
  p.documents = sanctioned ? [
    { id: `doc-${n}-1`, source_document_id: `SYN-DOC-${n}-1`, document_type: "SANCTION_ORDER", original_filename: `synthetic_sanction_order_${n}.pdf`, document_date: "2026-02-20",
      source_description: "Synthetic sanction order (reference only; no file stored).", is_reference_only: true, sha256: null, version: 1, record_status: "ACTIVE" },
    ...(status !== "SANCTIONED" ? [{ id: `doc-${n}-2`, source_document_id: `SYN-DOC-${n}-2`, document_type: "WORK_ORDER", original_filename: `synthetic_work_order_${n}.pdf`, document_date: "2026-03-05",
      source_description: "Synthetic work order (reference only).", is_reference_only: true, sha256: null, version: 1, record_status: "ACTIVE" }] : []),
  ] : [];
  return p;
}

export const buildProjects = () => ROWS.map(build);
export const NEXT_NUMBER = ROWS.length + 1;
