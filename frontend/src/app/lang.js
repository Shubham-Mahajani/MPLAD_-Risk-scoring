// Reactive UI language store (EN | हिन्दी). Translations live under ./locales/.
import { useCallback, useSyncExternalStore } from "react";
import en from "./locales/en";

const KEY = "mplads.lang";
const SUPPORTED = ["en", "hi"];
// English is bundled (base + fallback). Hindi is a separate async chunk, filled in by loadHindi().
const DICT = { en };

const saved = (() => {
  try {
    const v = window.localStorage.getItem(KEY);
    if (SUPPORTED.includes(v)) return v;
  } catch { /* storage unavailable */ }
  return "en";
})();
// "current" is the language whose dictionary is ready; until Hindi has loaded, English keeps showing.
let current = "en";
let wanted = saved;
let hiPromise = null;
const listeners = new Set();
if (typeof document !== "undefined") document.documentElement.lang = current;

function formatTemplate(str, vars) {
  if (!vars || typeof str !== "string") return str;
  return str.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : `{${k}}`));
}

export function getLang() {
  return current;
}

export function tr(key, vars, lang = current) {
  const dict = DICT[lang] || DICT.en;
  const raw = dict[key] ?? DICT.en[key] ?? key;
  return formatTemplate(raw, vars);
}

function loadHindi() {
  if (DICT.hi) return Promise.resolve(true);
  if (!hiPromise) {
    hiPromise = import("./locales/hi")
      .then((m) => { DICT.hi = m.default; return true; })
      .catch(() => { hiPromise = null; return false; }); // offline: stay on English, retry on next attempt
  }
  return hiPromise;
}

// Start fetching the Hindi chunk early (toggle hover/focus, idle). Never throws.
export function preloadHindi() {
  return loadHindi();
}

function apply(next, persist) {
  const changed = next !== current;
  current = next;
  if (persist) { try { window.localStorage.setItem(KEY, next); } catch { /* ignore */ } }
  if (typeof document !== "undefined") document.documentElement.lang = next;
  if (changed) listeners.forEach((l) => l());
}

function setLangValue(next) {
  if (!SUPPORTED.includes(next)) return;
  wanted = next;
  if (next === "en" || DICT.hi) { apply(next, true); return; }
  loadHindi().then((ok) => { if (ok && wanted === "hi") apply("hi", true); });
}

// Resolves once the saved language is usable; only Hindi users wait (English is synchronous).
export function initLang() {
  if (saved !== "hi") return Promise.resolve();
  return loadHindi().then((ok) => { if (ok) apply("hi", false); });
}

// Warm Hindi on idle only when the user is likely to need it.
if (typeof window !== "undefined") {
  const likely = saved === "hi" || String((typeof navigator !== "undefined" && navigator.language) || "").toLowerCase().startsWith("hi");
  if (likely) {
    const idle = window.requestIdleCallback || ((f) => setTimeout(f, 1500));
    window.addEventListener("load", () => idle(() => { loadHindi(); }), { once: true });
  }
}

const subscribe = (cb) => { listeners.add(cb); return () => listeners.delete(cb); };

export function useLang() {
  const lang = useSyncExternalStore(subscribe, () => current, () => "en");
  const t = useCallback((key, vars) => tr(key, vars, lang), [lang]);
  return { lang, setLang: setLangValue, t };
}
