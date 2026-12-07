// Table containment fuzz: injects hostile strings into every text cell/leaf and reports cells that spill, overlap or blow up rows.
// node frontend/e2e/tablefuzz.mjs --base http://localhost:3100 [--roles PLATFORM_ADMIN,...] [--routes /projects,/audit] [--vps 1366x650,390x844]
//   [--patterns id,hash,sentence,deva,email,url] [--json out.json]     env: CHROME_PATH (default: system Chrome on Windows/Linux/macOS)
// Needs playwright-core (npm i --no-save playwright-core, or NODE_PATH). Exit code 1 when any defect is found.
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright-core")); } catch { ({ chromium } = require(require.resolve("playwright-core", { paths: [process.cwd(), process.env.NODE_PATH || "."] }))); }

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > -1 ? process.argv[i + 1] : d; };
const base = arg("base", "http://localhost:3100");
const ROLES = arg("roles", "PLATFORM_ADMIN,DISTRICT_AUDITOR,DISTRICT_AUTHORITY,IMPLEMENTING_AGENCY,MP_OFFICE").split(",");
const ROUTES = arg("routes", "/home,/help,/map,/projects,/projects/@first,/ingestion,/risk-queue,/verification,/dashboard,/investigations,/investigations/@first,/evidence,/audit,/admin/users").split(",");
const VPS = arg("vps", "1920x960,1536x730,1366x650,1280x600,390x844").split(",").map((s) => s.split("x").map(Number));
const A80 = "ABCDEFGHIJ_KLMNOPQRST-UVWXYZ0123_456789ABCD-EFGHIJKLMN_OPQRSTUVWX-YZ0123456789_ABCDEF";
const PATTERNS = {
  id: A80, hash: "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
  sentence: "Construction of community hall and boundary wall near the old market road with additional drainage works ".repeat(2).slice(0, 200),
  deva: "प्रशासनिकस्वीकृतिप्रक्रिया".repeat(4),
  email: "very.long.officer.name.with.many.parts@subdivision.districtadministration.example.gov.in",
  url: "https://example.gov.in/mplads/projects/documents/very/long/path/segment/that/never/breaks/file_name_final_v2.pdf?token=abcdef0123456789",
};
const PATS = arg("patterns", Object.keys(PATTERNS).join(",")).split(",");
const chromePath = process.env.CHROME_PATH || ["C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => fs.existsSync(p));

// Runs in the page. pattern=null -> record baseline; otherwise mutate every cell text and measure.
const pageFn = ({ pattern, baseline }) => {
  const root = document.querySelector("main") || document.body;
  const CELL = "td,th,li,[class*='card'],[class*='tile'],[class*='-item'],[class*='stat'],[class*='kpi']";
  const skip = (el) => el.closest("nav,header,.topbar,.sidebar,[data-preview-ignore],script,style,svg,.overlay,.modal,.drawer,.popover,.tb-panel,footer");
  const sel = (el) => {
    const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
    const host = el.closest("[data-testid]");
    return (host ? `[${host.getAttribute("data-testid").replace(/(row|item|card|tile)-.*$/, "$1-*")}] ` : "") + el.tagName.toLowerCase() + (cls ? "." + cls : "");
  };
  const rows = [...root.querySelectorAll("tr")].filter((r) => !skip(r));
  if (!pattern) return { heights: rows.map((r) => r.getBoundingClientRect().height), docW: document.documentElement.scrollWidth, tableScroll: [...root.querySelectorAll("table")].map((t) => t.scrollWidth - (t.parentElement ? t.parentElement.clientWidth : 0)) };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const byParent = new Map();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const p = n.parentElement;
    if (!p || skip(p) || p.closest(".sr-only,[hidden],[aria-hidden=true]") || !n.nodeValue.trim() || !p.closest(CELL)) continue;
    if (p.closest("button,[role=tab],[role=tablist],label,select,option,textarea,thead,h1,h2")) continue;
    const cur = byParent.get(p);
    if (!cur || n.nodeValue.length > cur.nodeValue.length) byParent.set(p, n);
  }
  for (const [, n] of byParent) n.nodeValue = pattern;
  const out = [];
  const clipped = (el, cell) => { for (let p = el; p && p !== cell.parentElement; p = p.parentElement) { if (p !== el && getComputedStyle(p).overflowX !== "visible") return true; if (p === cell) return getComputedStyle(p).overflowX !== "visible"; } return false; };
  const textRect = (n) => { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect(); };
  for (const [p, n] of byParent) {
    const cell = p.closest(CELL);
    if (clipped(p, cell) || (getComputedStyle(p).overflowX !== "visible" && p !== cell && getComputedStyle(p).display !== "inline")) { /* contained by its own clip, but still check the clip box itself */ }
    const cr = cell.getBoundingClientRect(); if (!cr.width || !cr.height) continue;
    if (clipped(p, cell)) continue;
    const er = p.getBoundingClientRect(), tr = getComputedStyle(p).overflowX !== "visible" ? er : textRect(n);
    const left = Math.min(tr.left, er.left), right = Math.max(tr.right, er.right);
    const cs = getComputedStyle(cell);
    const L = cr.left + parseFloat(cs.borderLeftWidth || 0) - 1.5, R = cr.right - parseFloat(cs.borderRightWidth || 0) + 1.5;
    if (right > R || left < L) out.push({ kind: "spill", sel: sel(cell) + " > " + sel(p), over: Math.round(Math.max(right - R, L - left)), cellW: Math.round(cr.width) });
    else if (p.matches(".badge,.tag,.pill,.chip,[class*='pill']") && p.scrollWidth > p.clientWidth + 1 && getComputedStyle(p).overflowX === "visible") out.push({ kind: "pill", sel: sel(cell) + " > " + sel(p), over: p.scrollWidth - p.clientWidth, cellW: Math.round(cr.width) });
  }
  for (const r of rows) {
    if (r.closest("thead") && getComputedStyle(r.closest("thead")).position === "absolute") continue; // visually-hidden header in card mode
    const cs = [...r.children];
    for (let i = 0; i + 1 < cs.length; i++) { const a = cs[i].getBoundingClientRect(), b = cs[i + 1].getBoundingClientRect(); if (a.width && b.width && a.right > b.left + 1.5 && a.left < b.left && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1.5) { out.push({ kind: "overlap", sel: sel(r.closest("table") || r) + ` cells ${i + 1}/${i + 2} [${Math.round(a.left)}-${Math.round(a.right)}x${Math.round(a.top)}-${Math.round(a.bottom)} vs ${Math.round(b.left)}-${Math.round(b.right)}x${Math.round(b.top)}-${Math.round(b.bottom)}]`, over: Math.round(a.right - b.left) }); break; } }
  }
  rows.forEach((r, i) => { const h = r.getBoundingClientRect().height, b = Math.max((baseline.heights || [])[i] || 0, 40); if (h > b * 3 + 1) { const ch = (c) => { const g = document.createRange(); g.selectNodeContents(c); return g.getBoundingClientRect().height; }; const tc = [...r.children].sort((x, y) => ch(y) - ch(x))[0]; out.push({ kind: "rowgrow", sel: sel(r.closest("table") || r) + " > " + (tc ? sel(tc) + `:nth-child(${[...r.children].indexOf(tc) + 1})` + (tc.parentElement.parentElement.tagName === "THEAD" ? "(thead)" : "") : "?"), over: Math.round(h), cellW: Math.round(b) }); } });
  const docW = document.documentElement.scrollWidth;
  if (docW > innerWidth + 1 && !(baseline.docW > innerWidth + 1)) out.push({ kind: "pagescroll", sel: "document", over: docW - innerWidth });
  [...root.querySelectorAll("table")].forEach((t, i) => {
    const d = t.scrollWidth - (t.parentElement ? t.parentElement.clientWidth : 0); const b = (baseline.tableScroll || [])[i] || 0;
    if (innerWidth >= 1100 && d > 1 && b <= 1 && getComputedStyle(t.parentElement).overflowX === "visible") out.push({ kind: "tablewide", sel: sel(t), over: d });
  });
  const seen = new Set();
  return { defects: out.filter((d) => { const k = d.kind + d.sel; if (seen.has(k)) return false; seen.add(k); return true; }) };
};

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: chromePath, headless: true });
const results = [], errors = [];
try {
  for (const role of ROLES) for (const [w, h] of VPS) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage(); page.setDefaultTimeout(30000);
    page.on("pageerror", (e) => errors.push(`${role} pageerror ${e.message.slice(0, 120)}`));
    const first = {};
    for (let route of ROUTES) {
      const lbl = route;
      if (route.includes("@first")) {
        const list = route.startsWith("/projects") ? "/projects" : "/investigations";
        if (!(list in first)) {
          await page.goto(`${base}${list}?role=${role}`, { waitUntil: "domcontentloaded" }).catch(() => {}); await wait(2000);
          first[list] = await page.evaluate((l) => { const a = document.querySelector(`a[href^="${l}/"]`); return a ? a.getAttribute("href") : null; }, list);
        }
        if (!first[list]) continue; route = first[list];
      }
      try { await page.goto(`${base}${route}${route.includes("?") ? "&" : "?"}role=${role}`, { waitUntil: "domcontentloaded" }); } catch { errors.push(`${role} ${route} load timeout`); continue; }
      await wait(2200);
      const tabs = (route.startsWith("/projects/") || route.startsWith("/investigations/") || route === "/ingestion" || route === "/help")
        ? await page.$$eval("[role=tab]", (ts) => ts.map((t) => (t.textContent || "").trim().slice(0, 24))).catch(() => []) : [];
      const states = [{ name: "", i: -1 }, ...tabs.map((name, i) => ({ name, i }))];
      const openState = async (st) => { if (st.i >= 0) { await page.evaluate((i) => { const t = document.querySelectorAll("[role=tab]")[i]; if (t) t.click(); }, st.i); await wait(900); } };
      for (const st of states) {
        await openState(st);
        const fresh = await page.evaluate(pageFn, { pattern: null }).catch(() => null); if (!fresh) continue;
        for (const pn of PATS) {
          const res = await page.evaluate(pageFn, { pattern: PATTERNS[pn], baseline: fresh }).catch((e) => ({ defects: [{ kind: "harness", sel: String(e).slice(0, 80) }] }));
          for (const d of res.defects) results.push({ route: lbl + (st.name ? `#${st.name}` : ""), role, vp: `${w}x${h}`, pattern: pn, ...d });
          await page.reload({ waitUntil: "domcontentloaded" }).catch(() => {}); await wait(1500); await openState(st);
        }
      }
    }
    await ctx.close();
  }
} finally { await browser.close(); }
const agg = new Map();
for (const r of results) { const k = `${r.route} | ${r.sel} | ${r.kind}`; const a = agg.get(k) || { ...r, n: 0, pats: new Set(), vps: new Set() }; a.n++; a.pats.add(r.pattern); a.vps.add(r.vp); a.over = Math.max(a.over || 0, r.over || 0); agg.set(k, a); }
const list = [...agg.values()].sort((a, b) => b.n - a.n);
for (const a of list) console.log(`${String(a.n).padStart(4)}  ${a.route}  ${a.sel}  [${a.kind} +${a.over}px] pats=${[...a.pats]} vps=${[...a.vps]}`);
console.log(`defect groups: ${list.length}, raw hits: ${results.length}, page errors: ${errors.length}`);
errors.slice(0, 10).forEach((e) => console.log("ERR", e));
if (arg("json")) fs.writeFileSync(arg("json"), JSON.stringify({ results, errors }, null, 1));
process.exit(list.length || errors.length ? 1 : 0);
