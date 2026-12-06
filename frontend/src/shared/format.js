// Pure formatting helpers. Backend sends Decimals as strings; always go through toNumber().
import { getLang, tr } from "../app/lang";

const DASH = "-";

/** Parse number | Decimal string | null into a finite number, else null. Never turns missing into 0. */
export function toNumber(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : null;
}

const INR_FULL = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

/** Full Indian grouping: 12345678.5 -> "₹1,23,45,678.5". */
export function formatINRFull(v) {
  const n = toNumber(v);
  return n === null ? DASH : `₹${INR_FULL.format(n)}`;
}

/** Short lakh/crore form: "₹1.2 Cr", "₹45.0 L", "₹9,500". Set {full:true} for full grouping. */
export function formatINR(v, { full = false, digits = 1, lang = getLang() } = {}) {
  const n = toNumber(v);
  if (n === null) return DASH;
  if (full) return formatINRFull(n);
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(digits)} ${tr("commonCrUnit", null, lang)}`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(digits)} ${tr("commonLUnit", null, lang)}`;
  return `${sign}₹${INR_FULL.format(abs)}`;
}

/**
 * Compact Indian notation for KPI tiles: 46450000 -> "₹4.65 Cr", 1250000 -> "₹12.5 L", 9500 -> "₹9,500".
 * Trailing zeros are trimmed. Missing stays "-" (never zero). Use formatINRFull() for the title/aria-label.
 */
export function formatINRCompact(v, { digits = 2, lang = getLang() } = {}) {
  const n = toNumber(v);
  if (n === null) return DASH;
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  const trim = (x) => String(Number(x.toFixed(digits)));
  if (abs >= 1e7) return `${sign}₹${trim(abs / 1e7)} ${tr("commonCrUnit", null, lang)}`;
  if (abs >= 1e5) return `${sign}₹${trim(abs / 1e5)} ${tr("commonLUnit", null, lang)}`;
  return `${sign}₹${INR_FULL.format(abs)}`;
}

/** Ratio (0.42) or percent (42) to "42%". Default expects a ratio; pass {ratio:false} for percent values. */
export function formatPercent(v, { ratio = true, digits = 0 } = {}) {
  const n = toNumber(v);
  if (n === null) return DASH;
  return `${(ratio ? n * 100 : n).toFixed(digits)}%`;
}

export function formatKm(v, digits = 2, lang = getLang()) {
  const n = toNumber(v);
  return n === null ? DASH : `${n.toFixed(digits)} ${tr("commonKmUnit", null, lang)}`;
}

/** Risk score 0-100 to "42.5"; null stays "-" (unavailable, not zero). */
export function formatScore(v, digits = 1) {
  const n = toNumber(v);
  return n === null ? DASH : n.toFixed(digits);
}

/** Plain number with Indian grouping. */
export function formatNumber(v, digits = 2) {
  const n = toNumber(v);
  return n === null ? DASH : new Intl.NumberFormat("en-IN", { maximumFractionDigits: digits }).format(n);
}

const localeOf = (lang) => (lang === "hi" ? "hi-IN" : "en-IN");

/** ISO date or datetime to "12 Mar 2026". */
export function formatDate(v, lang = getLang()) {
  if (!v) return DASH;
  const d = new Date(v);
  return Number.isNaN(d.getTime())
    ? DASH
    : d.toLocaleDateString(localeOf(lang), { day: "2-digit", month: "short", year: "numeric" });
}

export function formatDateTime(v, lang = getLang()) {
  if (!v) return DASH;
  const d = new Date(v);
  return Number.isNaN(d.getTime())
    ? DASH
    : d.toLocaleString(localeOf(lang), { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** "3 days ago", "in 2 hours", "just now". `now` is injectable for tests. */
export function relativeTime(v, now = Date.now(), lang = getLang()) {
  if (!v) return DASH;
  const t = new Date(v).getTime();
  if (Number.isNaN(t)) return DASH;
  const diff = Math.round((t - now) / 1000);
  const abs = Math.abs(diff);
  if (abs < 45) return tr("commonJustNow", null, lang);
  const units = [
    ["Year", 31536000],
    ["Month", 2592000],
    ["Day", 86400],
    ["Hour", 3600],
    ["Minute", 60],
  ];
  for (const [key, secs] of units) {
    if (abs >= secs) {
      const n = Math.round(abs / secs);
      const unitWord = tr(`commonUnit${key}${n === 1 ? "" : "s"}`, null, lang);
      const label = `${n} ${unitWord}`;
      return diff < 0 ? tr("commonAgo", { label }, lang) : tr("commonInTime", { label }, lang);
    }
  }
  return tr("commonJustNow", null, lang);
}

/** Shorten a hash/id: "a1b2c3d4...f9e8d7c6". */
export function truncateHash(h, head = 8, tail = 6) {
  if (!h) return DASH;
  const s = String(h);
  return s.length <= head + tail + 1 ? s : `${s.slice(0, head)}…${s.slice(-tail)}`;
}
