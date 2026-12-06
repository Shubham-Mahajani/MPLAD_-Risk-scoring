// Tiny "recently viewed projects" store (browser localStorage only; never sent anywhere).
const KEY = "mplads.recent.projects.v1";
const MAX = 5;

function read() {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) || "[]");
    return Array.isArray(v) ? v.filter((x) => x && x.id) : [];
  } catch {
    return [];
  }
}

export function getRecent() {
  return read().slice(0, MAX);
}

export function rememberProject({ id, title, source_id }) {
  if (!id) return;
  try {
    const next = [{ id, title: title || "", source_id: source_id || "", at: new Date().toISOString() }, ...read().filter((x) => x.id !== id)].slice(0, MAX);
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable (private mode / quota): silently skip */
  }
}

export function clearRecent() {
  try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
}
