import { EXTRA_AGENCIES, EXTRA_CONSTITUENCIES, EXTRA_DISTRICTS } from "./world";
// SYNTHETIC reference data: fictional state, districts, agencies and users. Nothing here is real.
const J = (id, name, jurisdiction_type, parent, code) => ({
  id, name, jurisdiction_type, district_code: jurisdiction_type === "DISTRICT" ? code : null, state_code: "SP",
  parent_jurisdiction_id: parent, is_synthetic: true,
});

export const JURISDICTIONS = [
  J("jur-state-sp", "Synthetic Pradesh", "STATE", null),
  J("jur-d-nandipur", "Nandipur", "DISTRICT", "jur-state-sp", "SP-ND"),
  J("jur-d-kaveripuram", "Kaveripuram", "DISTRICT", "jur-state-sp", "SP-KV"),
  J("jur-d-sundarganj", "Sundarganj", "DISTRICT", "jur-state-sp", "SP-SG"),
  J("jur-c-nandipur-north", "Nandipur North", "CONSTITUENCY", "jur-d-nandipur"),
  J("jur-c-kaveripuram-central", "Kaveripuram Central", "CONSTITUENCY", "jur-d-kaveripuram"),
  ...EXTRA_DISTRICTS.map((d) => J(d.id, d.name, "DISTRICT", "jur-state-sp", d.code)),
  ...EXTRA_CONSTITUENCIES.map((c) => J(c.id, c.name, "CONSTITUENCY", c.parent)),
];
export const jur = (id) => JURISDICTIONS.find((j) => j.id === id);
const jref = (id) => { const j = jur(id); return { id: j.id, name: j.name, jurisdiction_type: j.jurisdiction_type, parent_jurisdiction_id: j.parent_jurisdiction_id }; };

const A = (n, name, agency_type, district_id) => ({
  id: `agy-${n}`, source_agency_id: `SYN-AGY-${String(n).padStart(3, "0")}`, name: `${name} (synthetic)`, agency_type, district_id,
  registration_reference: `SYN/REG/${1000 + n}`, is_active: true, is_synthetic: true,
});
export const AGENCIES = [
  A(1, "Nandipur Public Works Division", "PWD", "jur-d-nandipur"),
  A(2, "Nandipur Rural Energy Cell", "ENERGY", "jur-d-nandipur"),
  A(3, "Kaveripuram Water Supply Board", "WATER", "jur-d-kaveripuram"),
  A(4, "Kaveripuram Works Department", "PWD", "jur-d-kaveripuram"),
  A(5, "Sundarganj Block Development Works", "BLOCK", "jur-d-sundarganj"),
  ...EXTRA_AGENCIES.map((a) => A(...a)),
];
export const agency = (id) => AGENCIES.find((a) => a.id === id) || null;

const U = (id, email, display_name, role, jids, agency_id = null, last = "2026-12-05T09:12:00Z") => ({
  id, email, display_name, role, agency_id, is_active: true, last_login_at: last, created_at: "2026-09-01T10:00:00Z",
  jurisdictions: jids.map(jref), agency: agency_id ? { id: agency_id, name: agency(agency_id).name } : null,
});

// One signed-in user per role (what /auth/me returns in preview).
export const ME_BY_ROLE = {
  MP_OFFICE: U("usr-mp", "mp.office@synthetic.example", "Asha Verma (MP Office, synthetic)", "MP_OFFICE", ["jur-c-nandipur-north", "jur-c-anandgarh-east"]),
  DISTRICT_AUTHORITY: U("usr-da", "da.nandipur@synthetic.example", "Rohan Iyer (District Authority, synthetic)", "DISTRICT_AUTHORITY", ["jur-d-nandipur", "jur-d-anandgarh"]),
  DISTRICT_AUDITOR: U("usr-aud", "auditor@synthetic.example", "Meera Nair (District Auditor, synthetic)", "DISTRICT_AUDITOR", ["jur-d-nandipur", "jur-d-kaveripuram", "jur-d-ratnapura"]),
  IMPLEMENTING_AGENCY: U("usr-ia", "ia.pwd@synthetic.example", "Kabir Shah (Implementing Agency, synthetic)", "IMPLEMENTING_AGENCY", [], "agy-1"),
  PLATFORM_ADMIN: U("usr-adm", "admin@synthetic.example", "Priya Menon (Platform Admin, synthetic)", "PLATFORM_ADMIN", []),
};

export const USERS = [
  ...Object.values(ME_BY_ROLE),
  U("usr-da2", "da.kaveripuram@synthetic.example", "Sunita Rao (District Authority, synthetic)", "DISTRICT_AUTHORITY", ["jur-d-kaveripuram"], null, "2026-12-03T14:30:00Z"),
  U("usr-ia2", "ia.water@synthetic.example", "Imran Qureshi (Implementing Agency, synthetic)", "IMPLEMENTING_AGENCY", [], "agy-3", "2026-12-01T08:05:00Z"),
  { ...U("usr-new", "new.joiner@synthetic.example", "New Joiner (awaiting access, synthetic)", null, [], null, null) },
  { ...U("usr-old", "former.auditor@synthetic.example", "Former Auditor (deactivated, synthetic)", "DISTRICT_AUDITOR", ["jur-d-sundarganj"], null, "2026-06-11T11:00:00Z"), is_active: false },
];
export { jref };
