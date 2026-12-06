// Reactive UI language store (EN | हिन्दी). Translations live under ./locales/.
import { useCallback, useSyncExternalStore } from "react";
import en from "./locales/en";
import hi from "./locales/hi";

const KEY = "mplads.lang";
const SUPPORTED = ["en", "hi"];
const DICT = { en, hi };

let current = (() => {
  try {
    const v = window.localStorage.getItem(KEY);
    if (SUPPORTED.includes(v)) return v;
  } catch { /* storage unavailable */ }
  return "en";
})();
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

function setLangValue(next) {
  if (!SUPPORTED.includes(next) || next === current) return;
  current = next;
  try { window.localStorage.setItem(KEY, next); } catch { /* ignore */ }
  if (typeof document !== "undefined") document.documentElement.lang = next;
  listeners.forEach((l) => l());
}

const subscribe = (cb) => { listeners.add(cb); return () => listeners.delete(cb); };

export function useLang() {
  const lang = useSyncExternalStore(subscribe, () => current, () => "en");
  const t = useCallback((key, vars) => tr(key, vars, lang), [lang]);
  return { lang, setLang: setLangValue, t };
}
