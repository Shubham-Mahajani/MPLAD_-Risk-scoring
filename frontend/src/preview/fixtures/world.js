// SYNTHETIC world expansion for the dev-only preview: four more fictional districts and 30 more fictional projects
// (SYN-PRJ-031..060) so the map, dashboard district table and risk queue look realistic. Nothing here is real.
// Rows use the same tuple layout as fixtures/projects.js; recipes use the same layout as fixtures/risk.js.

export const EXTRA_DISTRICTS = [
  { id: "jur-d-anandgarh", name: "Anandgarh", code: "SP-AG" },
  { id: "jur-d-ratnapura", name: "Ratnapura", code: "SP-RT" },
  { id: "jur-d-devgadh", name: "Devgadh", code: "SP-DG" },
  { id: "jur-d-hirapur", name: "Hirapur", code: "SP-HP" },
];
export const EXTRA_CONSTITUENCIES = [{ id: "jur-c-anandgarh-east", name: "Anandgarh East", parent: "jur-d-anandgarh" }];
export const EXTRA_AGENCIES = [
  [6, "Anandgarh Public Works Division", "PWD", "jur-d-anandgarh"],
  [7, "Anandgarh Water Supply Board", "WATER", "jur-d-anandgarh"],
  [8, "Ratnapura Hill Roads Division", "PWD", "jur-d-ratnapura"],
  [9, "Devgadh Block Works", "BLOCK", "jur-d-devgadh"],
  [10, "Hirapur Rural Works Cell", "BLOCK", "jur-d-hirapur"],
];

const D1 = "jur-d-nandipur", D2 = "jur-d-kaveripuram", D3 = "jur-d-sundarganj";
const D4 = "jur-d-anandgarh", D5 = "jur-d-ratnapura", D6 = "jur-d-devgadh", D7 = "jur-d-hirapur";

// reference unit cost per category|unit (matches the synthetic benchmarks / peer medians used by the risk fixtures)
const BASE = { "Roads|km": 2400000, "Energy|nos": 32000, "Drinking Water|nos": 100000, "Drinking Water|km": 2250000, "Education|nos": 900000, "Community Halls|sqm": 20000, "Health|nos": 2000000 };
const T1R = { t: 1, id: "bm-roads", rate: "2400000.00", code: "SYN-BM-ROAD-01" };
const T1E = { t: 1, id: "bm-energy", rate: "32000.00", code: "SYN-BM-ENRG-01" };
const UNSANCTIONED = ["RECOMMENDED", "UNDER_FEASIBILITY_REVIEW", "REJECTED"];

// n, title, cat, unit, qty, factor(unit cost vs reference), status, district, agency#, start, end, location, payRatio, progress%, contractor, verified, dup[score,match]|NA, conc[score,share]|NA
/* eslint-disable */
const SPEC = [
  [31, "Bridge approach road, Bhawanipur crossing", "Roads", "km", 1.6, 1.75, "IN_PROGRESS", D1, 1, "2026-04-10", "2027-02-28", "Bhawanipur crossing", 0.78, 28, 2, false, [62, 3], [72, 0.71]],
  [32, "Footpath and drain, Kalyanpur market", "Roads", "km", 0.9, 1.05, "IN_PROGRESS", D1, 1, "2026-05-20", "2027-01-31", "Kalyanpur market", 0.4, 41, 1, true, [8, 1], [20, 0.34]],
  [33, "Rural link road, Sundarpur", "Roads", "km", 2.0, 1.3, "IN_PROGRESS", D1, 1, "2026-06-05", "2027-03-15", "Sundarpur", 0.5, 38, 1, true, [35, 13], [45, 0.45]],
  [34, "Borewell and tank, Sahebganj", "Drinking Water", "nos", 12, 1.55, "IN_PROGRESS", D2, 3, "2026-05-01", "2027-01-31", "Sahebganj", 0.72, 35, 4, false, [40, 15], [50, 0.5]],
  [35, "Classrooms, Kaveri Girls School", "Education", "nos", 5, 1.0, "IN_PROGRESS", D2, 3, "2026-06-01", "2027-02-28", "Kaveri Girls School", 0.45, 46, 4, true, [5, 20], [14, 0.3]],
  [36, "Solar streetlights, Kaveripuram market", "Energy", "nos", 45, 1.8, "COMPLETED", D2, 4, "2025-09-01", "2026-03-31", "Kaveripuram market", 1, 100, 3, true, [0, 18], [15, 0.3]],
  [37, "Culvert and causeway, Gopalpur", "Roads", "km", 0.6, 1.0, "COMPLETION_REPORTED", D3, 5, "2026-03-01", "2026-11-30", "Gopalpur", 0.98, 60, 2, false, [10, 26], "NA"],
  [38, "Handpump set, Sundarganj hamlets", "Drinking Water", "nos", 10, 1.0, "IN_PROGRESS", D3, 5, "2026-07-01", "2027-02-28", "Sundarganj hamlets", 0.3, 30, 4, true, [0, 27], "NA"],
  [39, "Library and e-centre, Sundarganj", "Education", "nos", 1, 1.0, "RECOMMENDED", D3, null, null, null, "Sundarganj", 0, 0, 1, true, "NA", "NA"],
  [40, "Ring road widening, Anandgarh east", "Roads", "km", 5.5, 1.95, "IN_PROGRESS", D4, 6, "2026-03-20", "2027-03-31", "Anandgarh east", 0.85, 32, 2, false, [58, 41], [68, 0.74]],
  [41, "Ring road service lane, Anandgarh east", "Roads", "km", 2.1, 1.9, "IN_PROGRESS", D4, 6, "2026-04-25", "2027-04-30", "Anandgarh east", 0.6, 30, 2, false, [62, 40], [68, 0.74]],
  [42, "Water supply pipeline, Anandgarh north", "Drinking Water", "km", 3.5, 1.4, "IN_PROGRESS", D4, 7, "2026-02-15", "2026-12-31", "Anandgarh north", 0.6, 45, 1, true, [30, 43], [40, 0.45]],
  [43, "Pipeline extension, Anandgarh north", "Drinking Water", "km", 2.0, 1.1, "AGENCY_ASSIGNED", D4, 7, "2026-12-10", "2027-08-31", "Anandgarh north", 0.1, 0, 1, true, [28, 42], "NA"],
  [44, "Solar streetlights, Anandgarh bazaar", "Energy", "nos", 80, 1.0, "COMPLETED", D4, 6, "2025-08-01", "2025-12-31", "Anandgarh bazaar", 1, 100, 3, true, [0, 18], [10, 0.25]],
  [45, "Community hall, Anandgarh Ward 5", "Community Halls", "sqm", 250, 1.1, "SANCTIONED", D4, null, "2027-02-01", "2027-10-31", "Ward 5, Anandgarh", 0, 0, 1, true, [4, 22], "NA"],
  [46, "Health sub-centre, Anandgarh south", "Health", "nos", 1, 1.0, "RECOMMENDED", D4, null, null, null, "Anandgarh south", 0, 0, 1, true, [3, 7], "NA"],
  [47, "Hill road, Ratnapura ghat section", "Roads", "km", 3.0, 1.6, "IN_PROGRESS", D5, 8, "2026-03-10", "2027-02-28", "Ratnapura ghat", 0.7, 33, 4, true, [45, 48], [60, 0.6]],
  [48, "Retaining wall, Ratnapura ghat road", "Roads", "km", 1.0, 1.6, "IN_PROGRESS", D5, 8, "2026-04-05", "2027-03-15", "Ratnapura ghat", 0.62, 35, 4, true, [45, 47], [60, 0.6]],
  [49, "Solar lights, Ratnapura bazaar", "Energy", "nos", 55, 1.1, "COMPLETED", D5, 8, "2025-10-01", "2026-02-28", "Ratnapura bazaar", 1, 100, 3, true, [0, 18], [12, 0.3]],
  [50, "Primary school block, Ratnapura", "Education", "nos", 3, 1.0, "IN_PROGRESS", D5, 8, "2026-06-10", "2027-03-31", "Govt Primary School, Ratnapura", 0.5, 52, 4, true, [6, 20], [10, 0.2]],
  [51, "Handpumps, Ratnapura tribal belt", "Drinking Water", "nos", 20, 1.2, "UNDER_VERIFICATION", D5, 8, "2025-11-01", "2026-07-31", "Ratnapura tribal belt", 0.9, 90, 4, true, [20, 6], [35, 0.4]],
  [52, "Community hall, Ratnapura Ward 2", "Community Halls", "sqm", 160, 1.0, "SANCTIONED", D5, null, "2027-02-15", "2027-10-31", "Ward 2, Ratnapura", 0, 0, 1, true, [0, 22], "NA"],
  [53, "Village road, Devgadh plateau", "Roads", "km", 2.8, 1.1, "IN_PROGRESS", D6, 9, "2026-05-01", "2027-02-28", "Devgadh plateau", 0.5, 48, 1, true, [5, 1], [15, 0.3]],
  [54, "Solar streetlights, Devgadh", "Energy", "nos", 35, 1.25, "COMPLETED", D6, 9, "2025-09-15", "2026-01-31", "Devgadh", 1, 100, 3, true, [0, 18], [18, 0.35]],
  [55, "Overhead tank, Devgadh Ward 1", "Drinking Water", "nos", 2, 1.0, "IN_PROGRESS", D6, 9, "2026-07-10", "2027-03-31", "Ward 1, Devgadh", 0.4, 40, 4, true, [8, 19], "NA"],
  [56, "Health centre repair, Devgadh", "Health", "nos", 1, 1.35, "UNDER_FEASIBILITY_REVIEW", D6, null, null, null, "Devgadh", 0, 0, 1, true, "NA", "NA"],
  [57, "Boundary wall, Devgadh school", "Education", "nos", 1, 1.0, "RECOMMENDED", D6, null, null, null, "Devgadh", 0, 0, 1, true, "NA", "NA"],
  [58, "Link road, Hirapur", "Roads", "km", 1.4, 1.45, "IN_PROGRESS", D7, 10, "2026-06-01", "2027-03-31", "Hirapur", 0.55, 40, 2, true, [20, 1], "NA"],
  [59, "Streetlights, Hirapur", "Energy", "nos", 25, 1.0, "SANCTIONED", D7, null, "2027-02-01", "2027-08-31", "Hirapur", 0, 0, 3, true, "NA", "NA"],
  [60, "Community hall, Hirapur", "Community Halls", "sqm", 140, 1.0, "RECOMMENDED", D7, null, null, null, "Hirapur", 0, 0, 1, true, "NA", "NA"],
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
