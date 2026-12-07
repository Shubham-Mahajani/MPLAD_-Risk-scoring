// SYNTHETIC progress-verification seed (preview only). Normalises every progress update to the verification shape
// (reported_by / verified_* fields) and plants a deliberate mix: pending, verified, one value-corrected verification,
// and rejections. All names and notes are fictional demo data.
import { agency } from "./people";

const DAY = 86400000;
const ago = (days, hour = 10) => { const d = new Date(Date.now() - days * DAY); d.setUTCHours(hour, 15, 0, 0); return d.toISOString(); };

// Reporter (Implementing Agency user) per agency; the two real preview IA users first, then fictional field officers.
const IA_USERS = {
  "agy-1": { id: "usr-ia", display_name: "Kabir Shah (Implementing Agency, synthetic)" },
  "agy-3": { id: "usr-ia2", display_name: "Imran Qureshi (Implementing Agency, synthetic)" },
  "agy-2": { id: "usr-ia-agy2", display_name: "Neha Pawar (Implementing Agency, synthetic)" },
  "agy-4": { id: "usr-ia-agy4", display_name: "Vikram Jadhav (Implementing Agency, synthetic)" },
  "agy-5": { id: "usr-ia-agy5", display_name: "Lakshmi Rao (Implementing Agency, synthetic)" },
  "agy-6": { id: "usr-ia-agy6", display_name: "Sachin Bhosale (Implementing Agency, synthetic)" },
  "agy-7": { id: "usr-ia-agy7", display_name: "Pooja Kale (Implementing Agency, synthetic)" },
  "agy-8": { id: "usr-ia-agy8", display_name: "Rahul Shinde (Implementing Agency, synthetic)" },
  "agy-9": { id: "usr-ia-agy9", display_name: "Anita More (Implementing Agency, synthetic)" },
  "agy-10": { id: "usr-ia-agy10", display_name: "Suresh Naik (Implementing Agency, synthetic)" },
};
const DA_REFS = {
  da: { id: "usr-da", display_name: "Rohan Kulkarni (District Authority, synthetic)" },
  da2: { id: "usr-da2", display_name: "Sunita Gowda (District Authority, synthetic)" },
  other: { id: "usr-da-other", display_name: "Verifying officer (District Authority, synthetic)" },
};
const verifierFor = (districtId) => (["jur-d-panchgangapur", "jur-d-bhimatheer"].includes(districtId) ? DA_REFS.da : districtId === "jur-d-godavarwadi" ? DA_REFS.da2 : DA_REFS.other);
export const reporterFor = (agencyId) => IA_USERS[agencyId] || { id: "usr-ia-x", display_name: "Field officer (Implementing Agency, synthetic)" };
export const DA_USER_REFS = DA_REFS;

// Explicit decisions planted on top of the base fixture: [project number, update index (1-based), decision]
const PLANTED = [
  // value-corrected verification, Panchgangapur (reported 27.33 -> verified 25.00)
  { n: 32, i: 2, status: "VERIFIED", value: "25.00", note: "Site measurement book supports 25%, not 27.33%; corrected figure recorded.", by: "da", days: 4 },
  // hero case: earlier update verified as reported
  { n: 3, i: 1, status: "VERIFIED", value: null, note: null, by: "da", days: 12 },
  // Bhimatheer: one verified, one rejection
  { n: 42, i: 2, status: "VERIFIED", value: null, note: null, by: "da", days: 3 },
  { n: 40, i: 2, status: "REJECTED", value: null, note: "Photo log and measurement entries do not match the reported 21.33%. Resubmit with dated site photographs.", by: "da", days: 6 },
  // Latest update REJECTED on two projects visible to the preview Implementing Agency (agy-1): the IA sees the banner and can resubmit
  { n: 1, i: 3, status: "REJECTED", value: null, note: "Reported 48% is not supported by the measurement book entries; please attach the dated measurement page and resubmit the figure.", by: "da", days: 2 },
  { n: 14, i: 2, status: "REJECTED", value: null, note: "Quantity is still not recorded for this link road, so the 22% figure cannot be checked. Resubmit once quantities are available.", by: "da", days: 4 },
  // Godavarwadi: value-corrected and a rejection (the latest update on each is the agency's resubmission, still pending)
  { n: 16, i: 2, status: "VERIFIED", value: "33.00", note: "Joint site measurement indicates 33%; verifier corrected the reported 36.67%.", by: "da2", days: 5 },
  { n: 15, i: 2, status: "REJECTED", value: null, note: "Reported milestone is not supported by the supplied record; please attach the measurement book page and resubmit.", by: "da2", days: 8 },
];

export function seedProgress(projects) {
  projects.forEach((p) => {
    const agy = p.implementing_agency_id;
    const rep = reporterFor(agy);
    p.progress_updates.forEach((u, idx) => {
      u.project_id = p.id;
      u.evidence_id = null;
      u.reported_by_user_id = rep.id;
      u.reported_by = { ...rep };
      u.reported_at = `${u.progress_date}T10:15:00.000Z`;
      u.reporting_agency_name = agy ? agency(agy)?.name || null : null;
      u.verified_physical_progress = null; u.verified_by_user_id = null; u.verified_by = null; u.verified_at = null; u.verification_note = null;
      if (u.verification_status === "VERIFIED") {
        const v = verifierFor(p.district_id);
        u.verified_physical_progress = u.reported_physical_progress;
        u.verified_by_user_id = v.id; u.verified_by = { ...v };
        u.verified_at = new Date(Date.parse(u.reported_at) + 4 * DAY).toISOString();
      }
      u._idx = idx + 1;
    });
    PLANTED.filter((x) => x.n === p._n).forEach((x) => {
      const u = p.progress_updates[x.i - 1];
      if (!u) return;
      const v = DA_REFS[x.by];
      u.verification_status = x.status;
      u.verified_physical_progress = x.status === "VERIFIED" ? (x.value || u.reported_physical_progress) : null;
      u.verified_by_user_id = v.id; u.verified_by = { ...v }; u.verified_at = ago(x.days, 11); u.verification_note = x.note;
      // reported date sits before the decision
      u.reported_at = ago(x.days + 3, 9);
    });
    // make the hero case and a few queue rows visibly aged so ordering/age is meaningful
    const last = p.progress_updates[p.progress_updates.length - 1];
    if (last && last.verification_status === "UNVERIFIED") {
      if (p._n === 3) last.reported_at = ago(19, 9);
      else if (p._n === 15 || p._n === 40) last.reported_at = ago(2, 9);
      else last.reported_at = ago(1 + ((p._n * 7) % 17), 9);
    }
    p.progress_updates.forEach((u) => { delete u._idx; });
  });
}
