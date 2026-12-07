import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, useLayoutEffect } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { ClipboardCheck, FileCheck2, FileSpreadsheet, FolderKanban, House, LayoutDashboard, LifeBuoy, ListOrdered, Map as MapIcon, Menu, PanelLeftClose, PanelLeftOpen, ScrollText,
  SearchCheck, ShieldAlert, ShieldCheck, Users, X } from "lucide-react";
import { useMe } from "./MeContext";
import { useLang } from "./lang";
import { useTx } from "../shared/tx";
import { useFetch } from "../shared/hooks";
import { HelpButton, LangToggle, NotificationsBell, ProfileMenu, SearchButton, useAttention } from "./TopbarWidgets";
import { AppFooter, BrandMark, Breadcrumbs, Spinner } from "../shared/ui";
import ErrorBoundary from "../shared/ErrorBoundary";
import "../shared/shell.css";

export function SyntheticBanner() {
  const { t } = useLang();
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    // No synchronous getBoundingClientRect during the commit (it forced a full style + layout pass mid-render and the new value
    // invalidated it again). ResizeObserver delivers the height after layout in the same frame, so reading it is free, and the
    // custom property is written only when it differs from what the stylesheet already applies (38px / 50px default).
    const root = document.documentElement;
    const ro = new ResizeObserver((entries) => {
      const e = entries[entries.length - 1];
      const next = Math.ceil(e.borderBoxSize && e.borderBoxSize[0] ? e.borderBoxSize[0].blockSize : e.target.getBoundingClientRect().height);
      if (parseFloat(window.getComputedStyle(root).getPropertyValue("--stack-h")) !== next) root.style.setProperty("--stack-h", `${next}px`);
    });
    ro.observe(el);
    return () => { ro.disconnect(); root.style.removeProperty("--stack-h"); };
  }, []);
  return (
    <div className="top-stack" ref={ref}>
      <div className="ribbon" aria-hidden="true" />
      <div className="synthetic-banner" data-testid="synthetic-data-banner" role="note">
        <ShieldAlert size={14} aria-hidden="true" />
        <span>{t("syntheticBanner")}</span>
      </div>
    </div>
  );
}

const RAIL_KEY = "mplads.nav.rail";
const DRAWER_QUERY = "(max-width: 1023.98px)";

function useIsDrawer() {
  const [m, setM] = useState(() => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(DRAWER_QUERY).matches : false));
  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const mq = window.matchMedia(DRAWER_QUERY);
    const on = () => setM(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return m;
}

function NavItem({ to, icon: Icon, label, testId, badge, rail, badgeAria }) {
  return (
    <NavLink to={to} className={({ isActive }) => `nav-item${isActive ? " active" : ""}`} data-testid={testId} data-label={label} title={rail ? label : undefined}
      aria-label={badge ? badgeAria : undefined}>
      <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
      <span className="nav-label">{label}</span>
      {badge > 0 && <span className="nav-badge" aria-hidden="true">{badge > 99 ? "99+" : badge}</span>}
    </NavLink>
  );
}

const SECTION_KEYS = { home: "home", dashboard: "dashboard", projects: "projects", "risk-queue": "riskQueue", investigations: "investigations", evidence: "evidence",
  ingestion: "ingestion", audit: "audit", users: "users", help: "help", map: "map", admin: "administration" };
const DETAIL_KEYS = { projects: "detailProject", investigations: "detailInvestigation", ingestion: "detailIngestion" };

function routeInfo(pathname, t, detailTitle, tx) {
  const parts = pathname.split("/").filter(Boolean);
  const crumbs = [{ label: t("breadcrumbHome"), to: "/home" }];
  let acc = "";
  parts.forEach((p, i) => {
    acc += `/${p}`;
    if (p === "home") return;
    const key = SECTION_KEYS[p];
    let label = key ? t(key) : p === "verification" && i === 0 ? tx("verify.nav", "Progress verification") : null;
    if (!label) label = i === 1 && DETAIL_KEYS[parts[0]] ? (detailTitle || t(DETAIL_KEYS[parts[0]])) : (p.length > 14 ? `${p.slice(0, 8)}…` : p);
    crumbs.push({ label, to: p === "admin" && i === 0 ? undefined : acc });
  });
  if (crumbs.length === 1) crumbs[0] = { label: t("breadcrumbHome") };
  return { crumbs, title: crumbs[crumbs.length - 1].label };
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Command palette, shortcuts and roles dialogs live in their own chunk: fetched on idle after first paint, on hover/focus of the search
// trigger, on the Ctrl/Cmd/"/" key-down that precedes the shortcut, and at the latest when first opened (never blocks the key press).
const loadOverlays = () => import("./TopbarOverlays");
const CommandPalette = lazy(() => loadOverlays().then((m) => ({ default: m.CommandPalette })));
const ShortcutsModal = lazy(() => loadOverlays().then((m) => ({ default: m.ShortcutsModal })));
const RolesModal = lazy(() => loadOverlays().then((m) => ({ default: m.RolesModal })));
let overlaysWarm = false;
function warmOverlays() {
  if (overlaysWarm) return;
  overlaysWarm = true;
  loadOverlays().catch(() => { overlaysWarm = false; });
}


export default function Layout() {
  const { me } = useMe();
  const perms = useMemo(() => new Set(me?.permissions || []), [me]);
  const can = useCallback((permission) => perms.has(permission), [perms]);
  const { t } = useLang();
  const tx = useTx();
  const { pathname } = useLocation();
  const isDrawer = useIsDrawer();
  const attention = useAttention();
  const [navOpen, setNavOpen] = useState(false);
  const [rail, setRail] = useState(() => { try { return window.localStorage.getItem(RAIL_KEY) === "1"; } catch { return false; } });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [rolesOpen, setRolesOpen] = useState(false);
  // overlays mount on first open (their chunk is usually already warm) and then stay mounted so Esc/close/focus-return behave as before
  const overlayUsed = useRef({ palette: false, shortcuts: false, roles: false });
  if (paletteOpen) overlayUsed.current.palette = true;
  if (shortcutsOpen) overlayUsed.current.shortcuts = true;
  if (rolesOpen) overlayUsed.current.roles = true;
  const [announce, setAnnounce] = useState("");
  const toggleRef = useRef(null);
  const closeRef = useRef(null);
  const asideRef = useRef(null);
  const wasOpen = useRef(false);
  const first = useRef(true);
  const mounted = useRef(false);
  const seg = pathname.split("/").filter(Boolean);
  const detailPath = seg[0] === "projects" && seg[1] && can("project.view") ? `/projects/${seg[1]}` : null;
  const detail = useFetch(detailPath, {}, { enabled: Boolean(detailPath) });
  const { crumbs, title } = routeInfo(pathname, t, detail.data?.title, tx);
  const railOn = rail && !isDrawer;

  const closePalette = useCallback(() => setPaletteOpen(false), []);
  const closeShortcuts = useCallback(() => setShortcutsOpen(false), []);
  const closeRoles = useCallback(() => setRolesOpen(false), []);
  const toggleRail = () => setRail((r) => { const n = !r; try { window.localStorage.setItem(RAIL_KEY, n ? "1" : "0"); } catch { /* ignore */ } return n; });

  // close drawer on navigation or when growing past the breakpoint
  useEffect(() => { setNavOpen(false); }, [pathname]);
  useEffect(() => { if (!isDrawer) setNavOpen(false); }, [isDrawer]);

  // drawer: focus close button on open, return focus to hamburger on close, Esc + focus trap
  useEffect(() => {
    if (navOpen && isDrawer) { wasOpen.current = true; closeRef.current?.focus(); }
    else if (wasOpen.current) { wasOpen.current = false; if (isDrawer) toggleRef.current?.focus(); }
  }, [navOpen, isDrawer]);
  useEffect(() => {
    if (!navOpen) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") { setNavOpen(false); return; }
      if (e.key !== "Tab" || !asideRef.current) return;
      const els = Array.from(asideRef.current.querySelectorAll(FOCUSABLE));
      if (!els.length) return;
      const a = els[0]; const z = els[els.length - 1];
      if (!asideRef.current.contains(document.activeElement)) { e.preventDefault(); a.focus(); }
      else if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [navOpen]);

  // every move to a different page starts at the very top (before paint, no smooth-scroll animation);
  // a #hash deep link (e.g. /help#scoring) keeps its own anchor scroll
  useLayoutEffect(() => {
    if (window.location.hash) return;
    if (!mounted.current) { mounted.current = true; return; } // first mount is already at the top (no forced layout)
    const root = document.documentElement;
    const prev = root.style.scrollBehavior;
    root.style.scrollBehavior = "auto";
    window.scrollTo(0, 0);
    root.style.scrollBehavior = prev;
  }, [pathname]);

  // document title follows title/lang changes; focus + announce only when the route (pathname) really changes
  const prevPath = useRef(pathname);
  const titleRef = useRef(title);
  titleRef.current = title;
  useEffect(() => { document.title = `${title} · ${t("appTitle")}`; }, [title, t]);
  useEffect(() => {
    if (first.current) { first.current = false; prevPath.current = pathname; return undefined; }
    if (prevPath.current === pathname) return undefined;
    prevPath.current = pathname;
    setAnnounce(`${t("navigated")} ${titleRef.current}`);
    let tries = 0; let timer;
    const focusHeading = () => {
      const main = document.getElementById("main-content");
      if (!main) return;
      const h = main.querySelector("h1");
      if (!h && tries++ < 8) { timer = setTimeout(focusHeading, 150); return; }
      const el = h || main;
      if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
      el.focus({ preventScroll: true });
    };
    timer = setTimeout(focusHeading, 80);
    return () => clearTimeout(timer);
  }, [pathname]);

  // global shortcuts: Ctrl/Cmd+K always; bare "/" and "?" only when not typing and not disabled (localStorage "mplads.shortcuts.off" = "1")
  useEffect(() => {
    const onKey = (e) => {
      const el = e.target;
      const tag = (el?.tagName || "").toLowerCase();
      const typing = ["input", "textarea", "select"].includes(tag) || el?.isContentEditable || el?.getAttribute?.("role") === "textbox" || el?.getAttribute?.("role") === "combobox";
      if (e.key === "Control" || e.key === "Meta" || e.key === "/" || e.key === "?") warmOverlays();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPaletteOpen(true); return; }
      if (typing || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.repeat) return;
      let off = false;
      try { off = window.localStorage.getItem("mplads.shortcuts.off") === "1"; } catch { /* ignore */ }
      if (off) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (e.key === "/") { e.preventDefault(); setPaletteOpen(true); }
      else if (e.key === "?") { e.preventDefault(); setShortcutsOpen(true); }
    };
    const openShortcuts = () => setShortcutsOpen(true);
    const openRoles = () => setRolesOpen(true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("mplads:shortcuts", openShortcuts);
    window.addEventListener("mplads:roles", openRoles);
    return () => { document.removeEventListener("keydown", onKey); window.removeEventListener("mplads:shortcuts", openShortcuts); window.removeEventListener("mplads:roles", openRoles); };
  }, []);

  // fetch the overlays chunk once the page has been painted and the browser is idle (after load; skipped on Save-Data / 2g)
  useEffect(() => {
    const conn = navigator.connection;
    if (conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || ""))) return undefined;
    const idle = window.requestIdleCallback || ((fn) => window.setTimeout(fn, 1500));
    const cancel = window.cancelIdleCallback || window.clearTimeout;
    let h; let timer;
    const start = () => { timer = window.setTimeout(() => { h = idle(warmOverlays, { timeout: 4000 }); }, 1200); };
    if (document.readyState === "complete") start(); else window.addEventListener("load", start, { once: true });
    return () => { window.removeEventListener("load", start); window.clearTimeout(timer); if (h) cancel(h); };
  }, []);

  const skip = useCallback((e) => {
    e.preventDefault();
    const main = document.getElementById("main-content");
    if (main) { main.setAttribute("tabindex", "-1"); main.focus(); }
  }, []);

  const { groups, pages } = useMemo(() => {
  const anyView = can("dashboard.view") || can("project.view") || can("audit.view");
  const groups = [
    { label: t("overview"), items: [
      anyView && { to: "/home", icon: House, label: t("home"), testId: "nav-home" },
      can("dashboard.view") && { to: "/dashboard", icon: LayoutDashboard, label: t("dashboard"), testId: "nav-dashboard" },
    ] },
    { label: t("work"), items: [
      can("project.view") && { to: "/projects", icon: FolderKanban, label: t("projects"), testId: "nav-projects" },
      can("ingestion.upload") && { to: "/ingestion", icon: FileSpreadsheet, label: t("ingestion"), testId: "nav-ingestion" },
      can("project.verify_progress") && {
        to: "/verification", icon: ClipboardCheck, label: tx("verify.nav", "Progress verification"), testId: "nav-verification", badge: attention.verify,
        badgeAria: tx("verify.nav.badgeAria", "{label}, {n} awaiting", { label: tx("verify.nav", "Progress verification"), n: attention.verify }),
      },
    ] },
    { label: t("intelligence"), items: [
      (can("risk.view") || can("risk.run")) && {
        to: "/risk-queue", icon: ListOrdered, label: t("riskQueue"), testId: "nav-risk-queue", badge: attention.high,
        badgeAria: t("navBadgeAria", { label: t("riskQueue"), badge: attention.high }),
      },
      (can("dashboard.view") || can("risk.view")) && { to: "/map", icon: MapIcon, label: t("map"), testId: "nav-map" },
      can("investigation.view") && { to: "/investigations", icon: SearchCheck, label: t("investigations"), testId: "nav-investigations" },
      can("evidence.view") && { to: "/evidence", icon: FileCheck2, label: t("evidence"), testId: "nav-evidence" },
    ] },
    { label: t("administration"), items: [
      can("audit.view") && { to: "/audit", icon: ScrollText, label: t("audit"), testId: "nav-audit" },
      can("users.manage") && { to: "/admin/users", icon: Users, label: t("users"), testId: "nav-admin-users" },
    ] },
    { label: t("help"), items: [{ to: "/help", icon: LifeBuoy, label: t("help"), testId: "nav-help" }] },
  ].map((g) => ({ ...g, items: g.items.filter(Boolean) })).filter((g) => g.items.length > 0);
  return { groups, pages: groups.flatMap((g) => g.items) };
  }, [can, t, tx, attention.verify, attention.high]);

  return (
    <div className={`shell${navOpen ? " nav-open" : ""}${railOn ? " rail" : ""}`}>
      <a href="#main-content" className="skip-link" onClick={skip} data-testid="skip-link">{t("skip")}</a>
      <SyntheticBanner />
      <div className="shell-body">
        <aside className="sidebar" ref={asideRef} data-testid="sidebar" id="app-sidebar" aria-label={t("primary")}>
          <div className="brand">
            <NavLink to="/home" className="brand-home" aria-label={t("brandHomeAria")} data-testid="brand-home">
              <BrandMark size={railOn ? 36 : 40} />
              <div className="brand-text">
                <div className="brand-name">{t("appTitle")}</div>
                <div className="brand-sub">{t("brandSub")}</div>
              </div>
            </NavLink>
            {isDrawer && (
              <button type="button" ref={closeRef} className="drawer-close" aria-label={t("closeNav")} onClick={() => setNavOpen(false)} data-testid="nav-close">
                <X size={20} aria-hidden="true" />
              </button>
            )}
          </div>
          <nav className="nav" aria-label={t("mainRegion")}>
            {groups.map((g) => (
              <div className="nav-group" key={g.label} role="group" aria-label={g.label}>
                <div className="nav-group-label" aria-hidden="true">{g.label}</div>
                {g.items.map((it) => <NavItem key={it.to} {...it} rail={railOn} />)}
              </div>
            ))}
          </nav>
          <div className="sidebar-foot">
            <div className="sidebar-note">
              <strong><ShieldCheck size={13} aria-hidden="true" /> {t("decisionOnly")}</strong>
              <span className="note-body">{t("decisionNote")}</span>
            </div>
            {!isDrawer && (
              <button type="button" className="rail-toggle" onClick={toggleRail} aria-pressed={rail} aria-label={rail ? t("expand") : t("collapse")}
                title={rail ? t("expand") : t("collapse")} data-testid="rail-toggle">
                {rail ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
                <span className="nav-label">{t("collapse")}</span>
              </button>
            )}
          </div>
        </aside>
        <button type="button" className="sidebar-scrim" aria-label={t("closeNav")} tabIndex={-1} onClick={() => setNavOpen(false)} />
        <div className="content-col">
          <header className="topbar" data-testid="topbar">
            {isDrawer && (
              <button type="button" ref={toggleRef} className="icon-btn topbar-menu tb-btn" aria-label={t("openNav")} aria-controls="app-sidebar" aria-expanded={navOpen}
                onClick={() => setNavOpen(true)} data-testid="nav-toggle">
                <Menu size={20} aria-hidden="true" />
              </button>
            )}
            <div className="topbar-crumbs"><Breadcrumbs items={crumbs} /></div>
            <SearchButton onClick={() => setPaletteOpen(true)} onIntent={warmOverlays} />
            <LangToggle className="tb-lang" />
            <HelpButton />
            <NotificationsBell attention={attention} />
            <ProfileMenu me={me} onShortcuts={() => setShortcutsOpen(true)} />
          </header>
          <main className="main" id="main-content" data-testid="main-content">
            <ErrorBoundary key={pathname}><Suspense fallback={<div className="route-loading" aria-busy="true"><Spinner label={t("loadingPage")} /></div>}><Outlet /></Suspense></ErrorBoundary>
          </main>
          <AppFooter />
        </div>
      </div>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{announce}</div>
      {overlayUsed.current.palette && <Suspense fallback={null}><CommandPalette open={paletteOpen} onClose={closePalette} pages={pages} /></Suspense>}
      {overlayUsed.current.shortcuts && <Suspense fallback={null}><ShortcutsModal open={shortcutsOpen} onClose={closeShortcuts} /></Suspense>}
      {overlayUsed.current.roles && <Suspense fallback={null}><RolesModal open={rolesOpen} onClose={closeRoles} /></Suspense>}
    </div>
  );
}
