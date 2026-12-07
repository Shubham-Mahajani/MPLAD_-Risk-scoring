import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CornerDownLeft, FileText, FolderKanban, Search, ShieldCheck } from "lucide-react";
import { useCan } from "./MeContext";
import { useLang } from "./lang";
import { labelRole } from "../shared/constants";
import { useFetch, useDebounced } from "../shared/hooks";
import { Modal } from "../shared/ui";

// Lazy-loaded overlays (command palette, shortcuts, roles). Layout imports this file with import() on first open / on idle.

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
