import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useClerk } from "@clerk/react";
import { Bell, BellRing, Check, CircleHelp, CornerDownLeft, FileText, FolderKanban, Keyboard, LifeBuoy, LogOut, Search, ShieldCheck, UserCog } from "lucide-react";
import { useCan } from "./MeContext";
import { useLang } from "./lang";
import { labelRole } from "../shared/constants";
import { useFetch, useDebounced } from "../shared/hooks";
import { Badge, Modal, useToast } from "../shared/ui";

const PREVIEW = process.env.REACT_APP_UI_PREVIEW === "true";
const PreviewRoleItems = PREVIEW ? require("../preview/PreviewShell").PreviewRoleItems : null;

/* ---- account actions: Clerk in real mode, mock in preview (constant per build, so hook order never changes) ---- */
function useClerkActions() {
  const clerk = useClerk();
  return { openProfile: () => clerk.openUserProfile?.(), signOut: () => clerk.signOut?.({ redirectUrl: "/" }), preview: false };
}
function usePreviewActions({ t }) {
  const toast = useToast();
  return { openProfile: null, signOut: () => toast.info(t("previewSignOut")), preview: true };
}
const useAccountActionsImpl = PREVIEW ? usePreviewActions : useClerkActions;

/* ---- generic popover: outside click, Esc, focus return ---- */
function usePopover() {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const btn = useRef(null);
  const close = useCallback((returnFocus = true) => { setOpen(false); if (returnFocus) btn.current?.focus(); }, []);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(true); } };
    document.addEventListener("mousedown", onDown);
    const onOut = (e) => { if (e.relatedTarget && wrap.current && !wrap.current.contains(e.relatedTarget)) setOpen(false); };
    const w = wrap.current;
    document.addEventListener("keydown", onKey);
    w?.addEventListener("focusout", onOut);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); w?.removeEventListener("focusout", onOut); };
  }, [open, close]);
  return { open, setOpen, wrap, btn, close };
}

/* ---- attention items derived from the cached dashboard summary ---- */
export function useAttention() {
  const can = useCan();
  const { t } = useLang();
  const enabled = can("dashboard.view");
  const { data } = useFetch("/dashboard/summary", {}, { enabled });
  return useMemo(() => {
    const bands = data?.risk_bands || {};
    const high = (bands.HIGH || 0) + (bands.CRITICAL || 0);
    const inv = data?.investigations_by_status || {};
    const escalated = inv.ESCALATED || 0;
    const active = Object.entries(inv).filter(([k]) => k !== "CLOSED").reduce((s, [, v]) => s + (v || 0), 0);
    const items = [];
    if (high > 0 && (can("risk.view") || can("risk.run"))) {
      items.push({
        id: "risk", to: "/risk-queue", tone: "high",
        text: t("attHighRiskText", { n: high, proj: t(high === 1 ? "attProjectSingle" : "attProjectPlural") }),
        sub: t("attHighRiskSub"),
      });
    }
    if (escalated > 0 && can("investigation.view")) {
      items.push({
        id: "esc", to: "/investigations", tone: "crit",
        text: t("attEscalatedText", { n: escalated, inv: t(escalated === 1 ? "attInvSingle" : "attInvPlural") }),
        sub: t("attEscalatedSub"),
      });
    }
    if (active > 0 && can("investigation.view")) {
      items.push({
        id: "inv", to: "/investigations", tone: "info",
        text: t("attInvActiveText", { n: active, inv: t(active === 1 ? "attInvSingle" : "attInvPlural") }),
        sub: t("attInvActiveSub"),
      });
    }
    return { high, items };
  }, [data, can, t]);
}

/* ---- language toggle ---- */
export function LangToggle({ className = "" }) {
  const { lang, setLang, t } = useLang();
  return (
    <div className={`lang-toggle ${className}`} role="group" aria-label={t("language")} data-testid="lang-toggle">
      <button type="button" aria-pressed={lang === "en"} lang="en" onClick={() => setLang("en")}>EN</button>
      <button type="button" aria-pressed={lang === "hi"} lang="hi" onClick={() => setLang("hi")}>हिन्दी</button>
    </div>
  );
}

/* ---- help button ---- */
export function HelpButton() {
  const { t } = useLang();
  return (
    <Link to="/help" className="icon-btn tb-btn tb-help" aria-label={t("help")} title={t("help")} data-testid="help-button">
      <CircleHelp size={18} aria-hidden="true" />
    </Link>
  );
}

/* ---- notifications ---- */
export function NotificationsBell({ attention }) {
  const { t } = useLang();
  const pop = usePopover();
  const id = useId();
  const n = attention.items.length;
  return (
    <div className="tb-pop" ref={pop.wrap}>
      <button type="button" ref={pop.btn} className="icon-btn tb-btn" aria-haspopup="dialog" aria-expanded={pop.open} aria-controls={id}
        aria-label={n ? `${t("notifications")}, ${n}` : t("notifications")} title={t("notifications")} onClick={() => pop.setOpen((o) => !o)} data-testid="notifications-button">
        {n ? <BellRing size={18} aria-hidden="true" /> : <Bell size={18} aria-hidden="true" />}
        {n > 0 && <span className="tb-dot" aria-hidden="true">{n}</span>}
      </button>
      {pop.open && (
        <div className="tb-panel" id={id} role="dialog" aria-label={t("notifications")} data-testid="notifications-panel">
          <div className="tb-panel-head">{t("needsAttention")}</div>
          {n === 0 ? (
            <div className="tb-empty"><Check size={20} aria-hidden="true" /><strong>{t("noNotifications")}</strong><span>{t("noNotificationsText")}</span></div>
          ) : (
            <ul className="tb-list">
              {attention.items.map((it) => (
                <li key={it.id}>
                  <Link to={it.to} onClick={() => pop.close(false)} className="tb-item">
                    <Badge tone={it.tone}>{it.tone === "info" ? t("attBadgeInfo") : it.tone === "crit" ? t("attBadgeCrit") : t("attBadgeReview")}</Badge>
                    <span><strong>{it.text}</strong><small>{it.sub}</small></span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/* ---- profile menu ---- */
const plainName = (me) => (me?.display_name || "").replace(/\s*\([^)]*\)\s*$/, "").trim() || me?.email;

function initialsOf(me) {
  const src = (plainName(me) || "?").trim();
  const parts = src.includes("@") ? src.split("@")[0].split(/[._-]+/) : src.split(/\s+/);
  return (parts[0]?.[0] || "?").concat(parts.length > 1 ? parts[parts.length - 1][0] : "").toUpperCase();
}

function scopeText(me, t) {
  if (me?.role === "PLATFORM_ADMIN") return t("allScope");
  if (me?.agency?.name || me?.agency_name) return me.agency?.name || me.agency_name;
  const names = (me?.jurisdictions || []).map((j) => j.name).filter(Boolean);
  return names.length ? names.join(", ") : t("noScope");
}

export function ProfileMenu({ me, onShortcuts }) {
  const { lang, setLang, t } = useLang();
  const pop = usePopover();
  const navigate = useNavigate();
  const actions = useAccountActionsImpl({ t });
  const [previewOpen, setPreviewOpen] = useState(false);
  const menu = useRef(null);
  const id = useId();

  const items = () => Array.from(menu.current?.querySelectorAll('[role^="menuitem"]') || []);
  useEffect(() => { if (pop.open) items()[0]?.focus(); }, [pop.open]);

  const onMenuKey = (e) => {
    const list = items();
    const i = list.indexOf(document.activeElement);
    let next = null;
    if (e.key === "ArrowDown") next = list[(i + 1) % list.length];
    else if (e.key === "ArrowUp") next = list[(i - 1 + list.length) % list.length];
    else if (e.key === "Home") next = list[0];
    else if (e.key === "End") next = list[list.length - 1];
    else if (e.key === "Tab") { pop.setOpen(false); return; }
    if (next) { e.preventDefault(); next.focus(); }
  };
  // close with focus return first, open any dialog on the next frame so it records the menu button (not <body>) as its return target
  const run = (fn) => () => { pop.close(true); requestAnimationFrame(() => fn()); };
  const onBtnKey = (e) => { if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !pop.open) { e.preventDefault(); pop.setOpen(true); } };

  const roleText = me?.role ? labelRole(me.role, lang) : t("commonNoRoleAssigned");

  return (
    <div className="tb-pop who" ref={pop.wrap} data-testid="current-user-info">
      <button type="button" ref={pop.btn} className="who-btn" aria-haspopup="menu" aria-expanded={pop.open} aria-controls={id}
        aria-label={`${t("profile")}: ${plainName(me) || ""}`} onClick={() => pop.setOpen((o) => !o)} onKeyDown={onBtnKey} data-testid="profile-menu-button">
        <span className="who-text">
          <span className="who-name">{plainName(me)}</span>
          <span className="who-role" data-testid="current-user-role">{roleText}</span>
        </span>
        <span className="avatar" aria-hidden="true">{initialsOf(me)}</span>
      </button>
      {pop.open && (
        <div className="tb-panel profile-panel" id={id} ref={menu} role="menu" aria-label={t("profile")} onKeyDown={onMenuKey} data-testid="profile-menu">
          <div className="profile-head" role="none">
            <span className="avatar lg" aria-hidden="true">{initialsOf(me)}</span>
            <div className="profile-id">
              <strong>{plainName(me)}</strong>
              {me?.display_name && <span className="profile-email">{me.email}</span>}
              <Badge tone="accent">{roleText}</Badge>
            </div>
          </div>
          <div className="profile-scope" role="none"><span>{t("scope")}</span>{scopeText(me, t)}</div>
          <div className="menu-sep" role="separator" />
          <button type="button" role="menuitem" className="menu-item" tabIndex={-1} onClick={run(() => (actions.preview ? setPreviewOpen(true) : actions.openProfile()))} data-testid="menu-account">
            <UserCog size={16} aria-hidden="true" />{t("account")}
          </button>
          <button type="button" role="menuitem" className="menu-item" tabIndex={-1} onClick={run(onShortcuts)} data-testid="menu-shortcuts">
            <Keyboard size={16} aria-hidden="true" />{t("shortcuts")}
          </button>
          <button type="button" role="menuitem" className="menu-item" tabIndex={-1} onClick={run(() => navigate("/help"))} data-testid="menu-help">
            <LifeBuoy size={16} aria-hidden="true" />{t("help")}
          </button>
          <div className="menu-sep" role="separator" />
          <div className="menu-label" role="none" aria-hidden="true">{t("language")}</div>
          <button type="button" role="menuitemradio" aria-checked={lang === "en"} className="menu-item" tabIndex={-1} lang="en" onClick={() => setLang("en")}>
            <span className="menu-check">{lang === "en" && <Check size={14} aria-hidden="true" />}</span>English
          </button>
          <button type="button" role="menuitemradio" aria-checked={lang === "hi"} className="menu-item" tabIndex={-1} lang="hi" onClick={() => setLang("hi")}>
            <span className="menu-check">{lang === "hi" && <Check size={14} aria-hidden="true" />}</span>हिन्दी
          </button>
          {PreviewRoleItems && <PreviewRoleItems />}
          <div className="menu-sep" role="separator" />
          <button type="button" role="menuitem" className="menu-item danger" tabIndex={-1} onClick={run(actions.signOut)} data-testid="menu-sign-out">
            <LogOut size={16} aria-hidden="true" />{t("signOut")}
          </button>
        </div>
      )}
      <Modal open={previewOpen} onClose={() => setPreviewOpen(false)} title={t("previewTitle")} size="sm" testId="preview-account-modal"
        footer={<button type="button" className="btn btn-primary" onClick={() => setPreviewOpen(false)} data-autofocus>{t("close")}</button>}>
        <p>{t("previewText")}</p>
      </Modal>
    </div>
  );
}

/* ---- command palette (ARIA combobox + listbox) ---- */
export function CommandPalette({ open, onClose, pages }) {
  const { t } = useLang();
  const navigate = useNavigate();
  const can = useCan();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef(null);
  const prev = useRef(null);
  const listId = useId();
  const dq = useDebounced(q.trim(), 250);
  const canProjects = can("project.view");
  const searching = open && canProjects && dq.length >= 2;
  const res = useFetch("/projects", { q: dq, page_size: 6 }, { enabled: searching });
  const projects = searching ? (Array.isArray(res.data) ? res.data : res.data?.items || []).slice(0, 6) : [];

  const needle = q.trim().toLowerCase();
  const pageHits = useMemo(() => pages.filter((p) => !needle || p.label.toLowerCase().includes(needle)), [pages, needle]);
  const rows = useMemo(() => [
    ...pageHits.map((p) => ({ key: `p:${p.to}`, kind: "page", to: p.to, label: p.label, icon: p.icon })),
    ...projects.map((p) => ({ key: `j:${p.id}`, kind: "project", to: `/projects/${p.id}`, label: p.title, sub: [p.source_project_id, p.district_name].filter(Boolean).join(" · ") })),
  ], [pageHits, projects]);

  useEffect(() => {
    if (!open) return undefined;
    prev.current = document.activeElement;
    setQ(""); setActive(0);
    const raf = requestAnimationFrame(() => input.current?.focus());
    const bodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { cancelAnimationFrame(raf); document.body.style.overflow = bodyOverflow; prev.current?.focus?.(); };
  }, [open]);
  useEffect(() => { setActive(0); }, [needle, projects.length]);

  if (!open) return null;
  const go = (row) => { if (!row) return; onClose(); navigate(row.to); };
  const onKey = (e) => {
    if (e.key === "Escape") { e.preventDefault(); onClose(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => (rows.length ? (a + 1) % rows.length : 0)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (rows.length ? (a - 1 + rows.length) % rows.length : 0)); }
    else if (e.key === "Home") { e.preventDefault(); setActive(0); }
    else if (e.key === "End") { e.preventDefault(); setActive(Math.max(rows.length - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); go(rows[active]); }
    else if (e.key === "Tab") e.preventDefault();
  };
  const optId = (i) => `${listId}-o${i}`;
  let idx = -1;
  const renderRow = (r) => {
    idx += 1;
    const i = idx;
    const Icon = r.kind === "project" ? FolderKanban : r.icon || FileText;
    return (
      <li key={r.key} id={optId(i)} role="option" aria-selected={i === active} className={`cp-row${i === active ? " active" : ""}`}
        onMouseMove={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => go(r)}>
        <Icon size={16} aria-hidden="true" />
        <span className="cp-label">{r.label}{r.sub && <small>{r.sub}</small>}</span>
        {i === active && <CornerDownLeft size={14} aria-hidden="true" className="cp-enter" />}
      </li>
    );
  };
  const pageRows = rows.filter((r) => r.kind === "page");
  const projRows = rows.filter((r) => r.kind === "project");
  return (
    <div className="cp-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} data-testid="command-palette-overlay">
      <div className="cp" role="dialog" aria-modal="true" aria-label={t("search")} data-testid="command-palette">
        <div className="cp-input">
          <Search size={18} aria-hidden="true" />
          <input ref={input} type="text" role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list" aria-activedescendant={rows.length ? optId(active) : undefined}
            aria-label={t("searchPlaceholder")} placeholder={t("searchPlaceholder")} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey}
            autoComplete="off" spellCheck="false" data-testid="command-palette-input" />
          <kbd>Esc</kbd>
        </div>
        <ul className="cp-list" id={listId} role="listbox" aria-label={t("search")}>
          {pageRows.length > 0 && <li role="presentation" className="cp-head">{t("pages")}</li>}
          {pageRows.map(renderRow)}
          {projRows.length > 0 && <li role="presentation" className="cp-head">{t("projectsGroup")}</li>}
          {projRows.map(renderRow)}
        </ul>
        <div className="cp-foot" role="status" aria-live="polite">
          {searching && res.isValidating && !projects.length ? t("searching") + "…"
            : rows.length === 0 ? `${t("noResults")}.` : dq.length < 2 && canProjects ? t("searchHint") : ""}
        </div>
      </div>
    </div>
  );
}

/* ---- search trigger ---- */
export function SearchButton({ onClick }) {
  const { t } = useLang();
  let slashOff = false;
  try { slashOff = window.localStorage.getItem("mplads.shortcuts.off") === "1"; } catch { /* ignore */ }
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || "");
  return (
    <button type="button" className="tb-search" onClick={onClick} aria-label={t("search")} aria-keyshortcuts={slashOff ? "Control+K Meta+K" : "Control+K Meta+K /"} data-testid="global-search-button">
      <Search size={16} aria-hidden="true" />
      <span className="tb-search-text">{t("search")}…</span>
      <kbd aria-hidden="true">{mac ? "⌘K" : "Ctrl K"}</kbd>
    </button>
  );
}

/* ---- keyboard shortcuts + roles modals ---- */
export function ShortcutsModal({ open, onClose }) {
  const { t } = useLang();
  const rows = [
    [["Ctrl", "K"], t("scCtrlK")], [["/"], t("scSlash")], [["?"], t("scQuestion")],
    [["Esc"], t("scEsc")], [["↑", "↓"], t("scArrows")], [["Enter"], t("scEnter")],
    [["Tab"], t("scTab")],
  ];
  return (
    <Modal open={open} onClose={onClose} title={t("shortcuts")} size="sm" testId="shortcuts-modal"
      footer={<button type="button" className="btn btn-primary" onClick={onClose} data-autofocus>{t("close")}</button>}>
      <dl className="kb-list">
        {rows.map(([keys, text]) => (
          <div key={text}><dt>{keys.map((k) => <kbd key={k}>{k}</kbd>)}</dt><dd>{text}</dd></div>
        ))}
      </dl>
    </Modal>
  );
}

const ROLE_INFO_KEYS = [
  ["MP_OFFICE", "roleInfoMp"],
  ["DISTRICT_AUTHORITY", "roleInfoDistrict"],
  ["IMPLEMENTING_AGENCY", "roleInfoAgency"],
  ["DISTRICT_AUDITOR", "roleInfoAuditor"],
  ["PLATFORM_ADMIN", "roleInfoAdmin"],
];
export function RolesModal({ open, onClose }) {
  const { lang, t } = useLang();
  return (
    <Modal open={open} onClose={onClose} title={t("roles")} testId="roles-modal"
      footer={<button type="button" className="btn btn-primary" onClick={onClose} data-autofocus>{t("close")}</button>}>
      <ul className="roles-list">
        {ROLE_INFO_KEYS.map(([r, key]) => <li key={r}><strong>{labelRole(r, lang)}</strong><span>{t(key)}</span></li>)}
      </ul>
      <p className="muted small"><ShieldCheck size={14} aria-hidden="true" style={{ verticalAlign: "-2px" }} /> {t("roleInfoDisclaimer")}</p>
    </Modal>
  );
}
