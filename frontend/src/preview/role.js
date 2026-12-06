import { ROLES } from "./rbac";

const KEY = "mplads.preview.role";
const MODE_KEY = "mplads.preview.mock";
export const MOCK_MODES = ["ok", "empty", "error", "slow"];

function fromUrl(name) {
  try { return new URLSearchParams(window.location.search).get(name); } catch { return null; }
}

/** URL ?role= wins (and is persisted); otherwise sessionStorage; otherwise DISTRICT_AUTHORITY. */
export function getPreviewRole() {
  const url = fromUrl("role");
  if (url && ROLES.includes(url)) { sessionStorage.setItem(KEY, url); return url; }
  const stored = sessionStorage.getItem(KEY);
  return ROLES.includes(stored) ? stored : "DISTRICT_AUTHORITY";
}

/** ?mock=ok|empty|error|slow : forces list endpoints empty / all GETs 500 / 2.5s latency. */
export function getMockMode() {
  const url = fromUrl("mock");
  if (url && MOCK_MODES.includes(url)) { sessionStorage.setItem(MODE_KEY, url); return url; }
  const stored = sessionStorage.getItem(MODE_KEY);
  return MOCK_MODES.includes(stored) ? stored : "ok";
}

export function setPreviewRole(role) { sessionStorage.setItem(KEY, role); }
export function setMockMode(mode) { sessionStorage.setItem(MODE_KEY, mode); }
