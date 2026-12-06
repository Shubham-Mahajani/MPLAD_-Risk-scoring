// SYNTHETIC audit ledger: 64 chained-looking events (hashes are fake, for display only).
const ACTIONS = [
  ["USER_FIRST_SIGN_IN", "user", "usr-da"], ["INGESTION_PREVIEWED", "ingestion_batch", "bat-0001"], ["INGESTION_CONFIRMED", "ingestion_batch", "bat-0001"],
  ["PROJECT_RECOMMENDED", "project", "prj-007"], ["PROJECT_FEASIBILITY_REVIEWED", "project", "prj-008"], ["PROJECT_SANCTION_DECIDED", "project", "prj-004"],
  ["PROJECT_AGENCY_ASSIGNED", "project", "prj-005"], ["PROJECT_STATUS_CHANGED", "project", "prj-010"], ["PROJECT_PAYMENT_RECORDED", "project", "prj-003"],
  ["PROJECT_PROGRESS_REPORTED", "project", "prj-001"], ["RISK_ASSESSMENT_RUN", "risk_assessment", "ra-3-v2"], ["SCORING_CONFIG_CREATED", "scoring_config", "cfg-2"],
  ["BENCHMARK_CREATED", "benchmark", "bm-roads"], ["PRICE_INDEX_CREATED", "price_index", "pi-2026-3"], ["USER_ACCESS_UPDATED", "user", "usr-ia2"],
  ["ADMIN_SUPPORT_ACCESS", "project_list", null], ["RECORD_UPDATED_BY_IMPORT", "project", "prj-014"], ["RECORD_WITHDRAWN_BY_IMPORT", "project", "prj-013"],
];
const ACTORS = ["usr-da", "usr-aud", "usr-adm", "usr-ia", "usr-mp"];
const EMAIL = { "usr-da": "da.panchgangapur@synthetic.example", "usr-aud": "auditor@synthetic.example", "usr-adm": "admin@synthetic.example", "usr-ia": "ia.pwd@synthetic.example", "usr-mp": "mp.office@synthetic.example" };
const hex = (n, salt) => {
  let h = "";
  let x = (n * 2654435761 + salt) >>> 0;
  for (let i = 0; i < 8; i++) { x = (Math.imul(x, 1103515245) + 12345) >>> 0; h += x.toString(16).padStart(8, "0"); }
  return h;
};

export const AUDIT_EVENTS = Array.from({ length: 64 }, (_, i) => {
  const seq = 64 - i;
  const [action, entity_type, entity_id] = ACTIONS[(seq * 5) % ACTIONS.length];
  const actor = ACTORS[(seq * 3) % ACTORS.length];
  const d = new Date(Date.UTC(2026, 11, 5, 12, 0, 0) - i * 5.3 * 3600 * 1000);
  return {
    id: `aud-${String(seq).padStart(4, "0")}`, sequence: seq, occurred_at: d.toISOString(), actor_user_id: actor, actor_email: EMAIL[actor], action, entity_type, entity_id,
    jurisdiction_id: actor === "usr-adm" ? null : "jur-d-panchgangapur", request_id: `req-${hex(seq, 1).slice(0, 12)}`,
    metadata: { note: "synthetic event", ...(action === "PROJECT_STATUS_CHANGED" ? { from_status: "IN_PROGRESS", to_status: "ON_HOLD", reason: "Monsoon stoppage" } : {}) },
    previous_event_hash: hex(seq - 1, 7), event_hash: hex(seq, 7),
  };
});
