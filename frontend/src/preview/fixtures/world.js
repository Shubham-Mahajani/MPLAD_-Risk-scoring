// SYNTHETIC world expansion for the dev-only preview: four more fictional districts and 30 more fictional projects
// (SYN-PRJ-031..060) so the map, dashboard district table and risk queue look realistic. Nothing here is real.
// Rows use the same tuple layout as fixtures/projects.js; recipes use the same layout as fixtures/risk.js.

export const EXTRA_DISTRICTS = [
  { id: "jur-d-bhimatheer", name: "Bhimatheer", code: "SYN-MH-BHT", state: "MH" },
  { id: "jur-d-sahyadrigad", name: "Sahyadrigad", code: "SYN-MH-SHG", state: "MH" },
  { id: "jur-d-wardhagad", name: "Wardhagad", code: "SYN-MH-WRD", state: "MH" },
  { id: "jur-d-tungabhadrapura", name: "Tungabhadrapura", code: "SYN-KA-TNG", state: "KA" },
];
export const EXTRA_CONSTITUENCIES = [{ id: "jur-c-bhimatheer", name: "Bhimatheer Lok Sabha Constituency (Synthetic)", parent: "jur-d-bhimatheer" }];
export const EXTRA_AGENCIES = [
  [6, "Bhimatheer Municipal Corporation Engineering Cell", "PWD", "jur-d-bhimatheer"],
  [7, "Bhimatheer Zilla Parishad Rural Water Supply Division", "WATER", "jur-d-bhimatheer"],
  [8, "Sahyadrigad Zilla Parishad Public Works Division", "PWD", "jur-d-sahyadrigad"],
  [9, "Wardhagad Panchayat Samiti Block Development Office", "BLOCK", "jur-d-wardhagad"],
  [10, "Tungabhadrapura Rural Drinking Water Board Division", "BLOCK", "jur-d-tungabhadrapura"],
];

const D1 = "jur-d-panchgangapur", D2 = "jur-d-godavarwadi", D3 = "jur-d-malnadpur";
const D4 = "jur-d-bhimatheer", D5 = "jur-d-sahyadrigad", D6 = "jur-d-wardhagad", D7 = "jur-d-tungabhadrapura";

// reference unit cost per category|unit (matches the synthetic benchmarks / peer medians used by the risk fixtures)
const BASE = { "Roads|km": 2400000, "Energy|nos": 32000, "Drinking Water|nos": 100000, "Drinking Water|km": 2250000, "Education|nos": 900000, "Community Halls|sqm": 20000, "Health|nos": 2000000 };
const T1R = { t: 1, id: "bm-roads", rate: "2400000.00", code: "SYN-BM-ROAD-01" };
const T1E = { t: 1, id: "bm-energy", rate: "32000.00", code: "SYN-BM-ENRG-01" };
const UNSANCTIONED = ["RECOMMENDED", "UNDER_FEASIBILITY_REVIEW", "REJECTED"];

// n, title, cat, unit, qty, factor(unit cost vs reference), status, district, agency#, start, end, location, payRatio, progress%, contractor, verified, dup[score,match]|NA, conc[score,share]|NA
/* eslint-disable */
const SPEC = [
  [31, "Bridge approach road, Kondhapur crossing", "Roads", "km", 1.6, 1.75, "IN_PROGRESS", D1, 1, "2026-04-10", "2027-02-28", "Kondhapur crossing", 0.78, 28, 2, false, [62, 3], [72, 0.71]],
  [32, "Footpath and drain, Sangamapur market", "Roads", "km", 0.9, 1.05, "IN_PROGRESS", D1, 1, "2026-05-20", "2027-01-31", "Sangamapur market", 0.4, 41, 1, true, [8, 1], [20, 0.34]],
  [33, "Rural link road, Ambegad", "Roads", "km", 2.0, 1.3, "IN_PROGRESS", D1, 1, "2026-06-05", "2027-03-15", "Ambegad", 0.5, 38, 1, true, [35, 13], [45, 0.45]],
  [34, "Borewell and tank, Kharadwadi", "Drinking Water", "nos", 12, 1.55, "IN_PROGRESS", D2, 3, "2026-05-01", "2027-01-31", "Kharadwadi", 0.72, 35, 4, false, [40, 15], [50, 0.5]],
  [35, "Classrooms, Godavari Girls School", "Education", "nos", 5, 1.0, "IN_PROGRESS", D2, 3, "2026-06-01", "2027-02-28", "Godavari Girls School", 0.45, 46, 4, true, [5, 20], [14, 0.3]],
  [36, "Solar streetlights, Godavarwadi market", "Energy", "nos", 45, 1.8, "COMPLETED", D2, 4, "2025-09-01", "2026-03-31", "Godavarwadi market", 1, 100, 3, true, [0, 18], [15, 0.3]],
  [37, "Culvert and causeway, Dhamnegaon", "Roads", "km", 0.6, 1.0, "COMPLETION_REPORTED", D3, 5, "2026-03-01", "2026-11-30", "Dhamnegaon", 0.98, 60, 2, false, [10, 26], "NA"],
  [38, "Handpump set, Malnadpur hamlets", "Drinking Water", "nos", 10, 1.0, "IN_PROGRESS", D3, 5, "2026-07-01", "2027-02-28", "Malnadpur hamlets", 0.3, 30, 4, true, [0, 27], "NA"],
  [39, "Library and e-centre, Malnadpur", "Education", "nos", 1, 1.0, "RECOMMENDED", D3, null, null, null, "Malnadpur", 0, 0, 1, true, "NA", "NA"],
  [40, "Ring road widening, Bhimatheer east", "Roads", "km", 5.5, 1.95, "IN_PROGRESS", D4, 6, "2026-03-20", "2027-03-31", "Bhimatheer east", 0.85, 32, 2, false, [58, 41], [68, 0.74]],
  [41, "Ring road service lane, Bhimatheer east", "Roads", "km", 2.1, 1.9, "IN_PROGRESS", D4, 6, "2026-04-25", "2027-04-30", "Bhimatheer east", 0.6, 30, 2, false, [62, 40], [68, 0.74]],
  [42, "Water supply pipeline, Bhimatheer north", "Drinking Water", "km", 3.5, 1.4, "IN_PROGRESS", D4, 7, "2026-02-15", "2026-12-31", "Bhimatheer north", 0.6, 45, 1, true, [30, 43], [40, 0.45]],
  [43, "Pipeline extension, Bhimatheer north", "Drinking Water", "km", 2.0, 1.1, "AGENCY_ASSIGNED", D4, 7, "2026-12-10", "2027-08-31", "Bhimatheer north", 0.1, 0, 1, true, [28, 42], "NA"],
  [44, "Solar streetlights, Bhimatheer bazaar", "Energy", "nos", 80, 1.0, "COMPLETED", D4, 6, "2025-08-01", "2025-12-31", "Bhimatheer bazaar", 1, 100, 3, true, [0, 18], [10, 0.25]],
  [45, "Community hall, Bhimatheer Ward 5", "Community Halls", "sqm", 250, 1.1, "SANCTIONED", D4, null, "2027-02-01", "2027-10-31", "Ward 5, Bhimatheer", 0, 0, 1, true, [4, 22], "NA"],
  [46, "Health sub-centre, Bhimatheer south", "Health", "nos", 1, 1.0, "RECOMMENDED", D4, null, null, null, "Bhimatheer south", 0, 0, 1, true, [3, 7], "NA"],
  [47, "Hill road, Sahyadrigad ghat section", "Roads", "km", 3.0, 1.6, "IN_PROGRESS", D5, 8, "2026-03-10", "2027-02-28", "Sahyadrigad ghat", 0.7, 33, 4, true, [45, 48], [60, 0.6]],
  [48, "Retaining wall, Sahyadrigad ghat road", "Roads", "km", 1.0, 1.6, "IN_PROGRESS", D5, 8, "2026-04-05", "2027-03-15", "Sahyadrigad ghat", 0.62, 35, 4, true, [45, 47], [60, 0.6]],
  [49, "Solar lights, Sahyadrigad bazaar", "Energy", "nos", 55, 1.1, "COMPLETED", D5, 8, "2025-10-01", "2026-02-28", "Sahyadrigad bazaar", 1, 100, 3, true, [0, 18], [12, 0.3]],
  [50, "Primary school block, Sahyadrigad", "Education", "nos", 3, 1.0, "IN_PROGRESS", D5, 8, "2026-06-10", "2027-03-31", "ZP Primary School, Sahyadrigad", 0.5, 52, 4, true, [6, 20], [10, 0.2]],
  [51, "Handpumps, Sahyadrigad tribal belt", "Drinking Water", "nos", 20, 1.2, "UNDER_VERIFICATION", D5, 8, "2025-11-01", "2026-07-31", "Sahyadrigad tribal belt", 0.9, 90, 4, true, [20, 6], [35, 0.4]],
  [52, "Community hall, Sahyadrigad Ward 2", "Community Halls", "sqm", 160, 1.0, "SANCTIONED", D5, null, "2027-02-15", "2027-10-31", "Ward 2, Sahyadrigad", 0, 0, 1, true, [0, 22], "NA"],
  [53, "Village road, Wardhagad plateau", "Roads", "km", 2.8, 1.1, "IN_PROGRESS", D6, 9, "2026-05-01", "2027-02-28", "Wardhagad plateau", 0.5, 48, 1, true, [5, 1], [15, 0.3]],
  [54, "Solar streetlights, Wardhagad", "Energy", "nos", 35, 1.25, "COMPLETED", D6, 9, "2025-09-15", "2026-01-31", "Wardhagad", 1, 100, 3, true, [0, 18], [18, 0.35]],
  [55, "Overhead tank, Wardhagad Ward 1", "Drinking Water", "nos", 2, 1.0, "IN_PROGRESS", D6, 9, "2026-07-10", "2027-03-31", "Ward 1, Wardhagad", 0.4, 40, 4, true, [8, 19], "NA"],
  [56, "Health centre repair, Wardhagad", "Health", "nos", 1, 1.35, "UNDER_FEASIBILITY_REVIEW", D6, null, null, null, "Wardhagad", 0, 0, 1, true, "NA", "NA"],
  [57, "Boundary wall, Wardhagad school", "Education", "nos", 1, 1.0, "RECOMMENDED", D6, null, null, null, "Wardhagad", 0, 0, 1, true, "NA", "NA"],
  [58, "Link road, Tungabhadrapura", "Roads", "km", 1.4, 1.45, "IN_PROGRESS", D7, 10, "2026-06-01", "2027-03-31", "Tungabhadrapura", 0.55, 40, 2, true, [20, 1], "NA"],
  [59, "Streetlights, Tungabhadrapura", "Energy", "nos", 25, 1.0, "SANCTIONED", D7, null, "2027-02-01", "2027-08-31", "Tungabhadrapura", 0, 0, 3, true, "NA", "NA"],
  [60, "Community hall, Tungabhadrapura", "Community Halls", "sqm", 140, 1.0, "RECOMMENDED", D7, null, null, null, "Tungabhadrapura", 0, 0, 1, true, "NA", "NA"],
];
/* eslint-enable */

const k1000 = (v) => Math.round(v / 1000) * 1000;

export const EXTRA_ROWS = SPEC.map(([n, title, cat, unit, qty, f, status, did, agy, start, end, loc, pay, prog, ctr]) => {
  const total = k1000((BASE[`${cat}|${unit}`] || 1000000) * f * qty);
  const unsanc = UNSANCTIONED.includes(status);
  return [n, title, cat, unit, qty, k1000(total * 0.97), unsanc ? null : total, status, did, agy, start, end, loc, pay, prog, ctr];
});

export const EXTRA_RECIPES = Object.fromEntries(SPEC.map((t) => {
  const n = t[0], key = `${t[2]}|${t[3]}`, prog = t[13], ver = t[15], dup = t[16], conc = t[17];
  const base = BASE[key] || 1000000;
  const cost = key === "Roads|km" ? T1R : key === "Energy|nos" ? T1E : { t: 2, tier: 2, median: base, q3: Math.round(base * 1.07), n: 5 + (n % 7) };
  return [n, [cost, prog > 0 ? [t[12], prog / 100, ver] : "NA", dup, conc]];
}));
