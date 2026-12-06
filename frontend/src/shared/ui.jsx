import { createContext, memo, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { AlertTriangle, Check, CheckCircle2, ChevronDown, Info, Loader2, Lock, OctagonAlert, X } from "lucide-react";
import { formatINRCompact, formatINRFull } from "./format";
import { getLang, tr, useLang } from "../app/lang";
import { labelProjectStatus, labelRiskBand } from "./constants";
import "./ds.css";

export { AppFooter, BrandMark, SkylineFooter } from "./Footer";

const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });

function MoneyImpl({ value, testId }) {
  const { t } = useLang();
  if (value === null || value === undefined) return <span className="muted" data-testid={testId}>{t("commonNotRecorded")}</span>;
  return <span className="num" data-testid={testId}>{money.format(String(value))}</span>;
}

/** KPI-friendly money: "₹4.65 Cr" with the full value in title + aria-label. Missing -> "Not recorded" (never zero). */
function MoneyCompactImpl({ value, digits = 2, testId }) {
  const { lang, t } = useLang();
  if (value === null || value === undefined || value === "") return <span className="muted" data-testid={testId}>{t("commonNotRecorded")}</span>;
  const full = formatINRFull(value);
  return <abbr className="money-compact num" title={full} aria-label={full} data-testid={testId}>{formatINRCompact(value, { digits, lang })}</abbr>;
}

export function formatDate(v) {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString(getLang() === "hi" ? "hi-IN" : "en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatDateTime(v) {
  if (!v) return "—";
  return new Date(v).toLocaleString(getLang() === "hi" ? "hi-IN" : "en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export const humanize = (s) => (s ? String(s).replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : "—");

function TagImpl({ children, tone = "neutral", testId }) {
  return <span className={`tag tag-${tone}`} data-testid={testId}>{children}</span>;
}

export function Spinner({ label }) {
  const { t } = useLang();
  return <div className="spinner" role="status" data-testid="loading-indicator"><Loader2 size={16} className="spin" /> {label ?? t("commonLoading")}…</div>;
}


export function NoAccess({ title, allowed, children, error, testId = "no-access" }) {
  const { t } = useLang();
  const heading = title ?? t("commonNoAccessDefaultTitle");
  return (
    <div className="no-access" role="region" aria-label={heading} data-testid={testId}>
      <span className="no-access-icon"><Lock size={26} aria-hidden="true" /></span>
      <h2 className="no-access-title">{heading}</h2>
      {allowed && <p className="no-access-who">{t("commonNoAccessAvailableTo")} <strong>{allowed}</strong>.</p>}
      <p className="muted">{children || t("commonNoAccessDefaultBody")}</p>
      <div className="no-access-actions btn-group-equal">
        <Link className="btn btn-primary" to="/home" data-testid="no-access-home">{t("commonNoAccessGoHome")}</Link>
        <Link className="btn btn-ghost" to="/help#roles" data-testid="no-access-help">{t("commonNoAccessRoleQuestion")}</Link>
      </div>
      {error && (
        <details className="no-access-tech">
          <summary>{t("commonNoAccessTechDetails")}</summary>
          <div className="mono small">{error.code}{error.message ? ` - ${error.message}` : ""}{error.requestId ? ` (${t("commonRequestLower")} ${error.requestId})` : ""}</div>
        </details>
      )}
    </div>
  );
}

export function ErrorNote({ error, testId = "error-note" }) {
  if (!error) return null;
  if (error.code === "FORBIDDEN" || error.status === 403) return <NoAccess error={error} testId={testId} />;
  return (
    <div className="error-note" role="alert" data-testid={testId}>
      <strong>{error.code}</strong> — {error.message}
      {error.details?.length > 0 && (
        <ul>{error.details.map((d, i) => <li key={i}>{d.field ? `${d.field}: ` : ""}{d.message}</li>)}</ul>
      )}
      {error.requestId && <div className="mono small muted">{tr("commonRequest")} {error.requestId}</div>}
    </div>
  );
}
function EmptyImpl({ title, children, testId = "empty-state", icon: Icon, action }) {
  return (
    <div className="empty" data-testid={testId}>
      {Icon && <span className="empty-icon"><Icon size={22} aria-hidden="true" /></span>}
      <p className="empty-title">{title}</p>
      {children && <p className="muted">{children}</p>}
      {action && <div className="empty-actions">{action}</div>}
    </div>
  );
}

export function PageHeader({ kicker, title, children }) {
  return (
    <header className="page-header">
      <div>
        {kicker && <p className="kicker">{kicker}</p>}
        <h1>{title}</h1>
      </div>
      {children && <div className="page-actions">{children}</div>}
    </header>
  );
}

function PagerImpl({ meta, onPage }) {
  const { t } = useLang();
  if (!meta) return null;
  const pages = Math.max(1, Math.ceil(meta.total / meta.page_size));
  return (
    <div className="pager" data-testid="pager">
      <span className="muted">{t("commonPagerSummary", { total: meta.total, page: meta.page, pages })}</span>
      <button className="btn btn-ghost btn-equal pager-btn" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)} data-testid="pager-prev">{t("commonPrevious")}</button>
      <button className="btn btn-ghost btn-equal pager-btn" disabled={meta.page >= pages} onClick={() => onPage(meta.page + 1)} data-testid="pager-next">{t("commonNext")}</button>
    </div>
  );
}

/* ==========================================================================
   Design-system components (see DESIGN_SYSTEM.md)
   ========================================================================== */
const cx = (...a) => a.filter(Boolean).join(" ");

export function Card({ title, subtitle, actions, children, flush = false, className, testId }) {
  return (
    <section className={cx("card", flush && "flush", className)} data-testid={testId}>
      {(title || actions) && (
        <div className="card-head">
          <div>
            {title && <h2 className="panel-title">{title}</h2>}
            {subtitle && <p className="card-sub">{subtitle}</p>}
          </div>
          {actions && <div className="page-actions">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

function StatCardImpl({ label, value, hint, tone = "accent", icon: Icon, testId }) {
  return (
    <div className={cx("stat-card", `tone-${tone}`)} data-testid={testId}>
      <div className="stat-label"><span>{label}</span>{Icon && <Icon size={16} aria-hidden="true" />}</div>
      <div className="stat-value">{value ?? "—"}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}

export function StatGrid({ children }) {
  return <div className="stat-grid">{children}</div>;
}

export function SectionHeader({ title, count, subtitle, children, testId }) {
  return (
    <div className="section-head" data-testid={testId}>
      <div>
        <h2>{title}{count !== undefined && count !== null && <span className="count">{count}</span>}</h2>
        {subtitle && <p className="sub">{subtitle}</p>}
      </div>
      {children && <div className="page-actions">{children}</div>}
    </div>
  );
}

function BadgeImpl({ children, tone = "neutral", testId }) {
  return <span className={`badge tag-${tone}`} data-testid={testId}>{children}</span>;
}

const BAND_LABELS = { INSUFFICIENT_DATA: "Insufficient data", NOT_ASSESSED: "Not assessed" };
function RiskBadgeImpl({ band, testId }) {
  const { lang, t } = useLang();
  const key = String(band || "NOT_ASSESSED").toUpperCase();
  return (
    <span className={`badge risk-badge risk-${key.toLowerCase()}`} data-testid={testId} title={t("commonRiskBadgeTitle")}>
      {labelRiskBand(key, lang)}
    </span>
  );
}

const STATUS_TONES = { ACTIVE: "ok", APPROVED: "ok", COMPLETED: "ok", CONFIRMED: "ok", CLOSED: "info", OPEN: "info", PENDING: "warn", DRAFT: "neutral", PREVIEWED: "info", REJECTED: "error", FAILED: "error", FLAGGED: "warn" };
function StatusPillImpl({ status, tone, children, testId }) {
  const { lang, t } = useLang();
  const key = String(status || "").toUpperCase();
  const stTone = tone || STATUS_TONES[key] || "neutral";
  const label = t(`pill${key}`) !== `pill${key}` ? t(`pill${key}`) : labelProjectStatus(key, lang) !== key ? labelProjectStatus(key, lang) : humanize(status);
  return <span className={cx("status-pill", `tone-${stTone}`)} data-testid={testId}>{children || label}</span>;
}


/**
 * DataTable props (all optional, backward compatible):
 *  responsive: "cards" (default; stacked cards under 640px, cells get data-label from <th>) | "scroll"
 *  density: "comfortable" | "compact" (controlled); densityToggle: show built-in toggle
 *  columns: [{ width, min, max, nowrap, align }] per column index (width hints)
 */
export function DataTable({ children, tall = false, sticky = false, caption, compact = false, className, testId, responsive = "cards", density, densityToggle = false, columns }) {
  const { t } = useLang();
  const [localDensity, setLocalDensity] = useState(compact ? "compact" : "comfortable");
  const dens = density || (densityToggle ? localDensity : compact ? "compact" : "comfortable");
  const ref = useRef(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    if (responsive === "cards") {
      // display:block in card mode drops native table semantics in some AT: restore them explicitly
      root.querySelector("table")?.setAttribute("role", "table");
      root.querySelectorAll("thead, tbody, tfoot").forEach((e) => e.setAttribute("role", "rowgroup"));
      root.querySelectorAll("tr").forEach((e) => e.setAttribute("role", "row"));
      root.querySelectorAll("th").forEach((e) => e.setAttribute("role", e.closest("thead") ? "columnheader" : "rowheader"));
      root.querySelectorAll("td").forEach((e) => e.setAttribute("role", "cell"));
    }
    const heads = Array.from(root.querySelectorAll("thead tr:last-child th"));
    const labels = heads.map((h) => (h.getAttribute("aria-label") || h.textContent || "").trim());
    root.querySelectorAll("tbody tr").forEach((tr) => {
      Array.from(tr.children).forEach((td, i) => {
        if (td.tagName !== "TD" || td.colSpan > 1) return;
        if (labels[i] && td.getAttribute("data-label") !== labels[i]) td.setAttribute("data-label", labels[i]);
      });
    });
    if (columns) {
      const px = (v) => (typeof v === "number" ? `${v}px` : v);
      root.querySelectorAll("tr").forEach((tr) => {
        Array.from(tr.children).forEach((c, i) => {
          const k = columns[i];
          if (!k || c.colSpan > 1) return;
          if (k.min) c.style.minWidth = px(k.min);
          if (k.max) c.style.maxWidth = px(k.max);
          if (k.width) c.style.width = px(k.width);
          if (k.nowrap) c.classList.add("nowrap");
          if (k.align === "right") c.classList.add("right");
        });
      });
    }
  });
  return (
    <>
      {densityToggle && !density && (
        <div className="table-tools">
          <span className="muted small">{t("commonRowDensity")}</span>
          <div className="density" role="group" aria-label={t("commonRowDensity")}>
            {["comfortable", "compact"].map((d) => (
              <button key={d} type="button" aria-pressed={dens === d} onClick={() => setLocalDensity(d)}>{d === "compact" ? t("commonCompact") : t("commonComfortable")}</button>
            ))}
          </div>
        </div>
      )}
      <div ref={ref} className={cx("table-wrap", tall && "tall", sticky && "sticky", responsive === "cards" && "cards")} data-testid={testId} tabIndex={0} role="region" aria-label={caption || t("commonDataTable")}>
        <table className={cx("table", dens === "compact" && "compact", className)}>
          {caption && <caption className="sr-only">{caption}</caption>}
          {children}
        </table>
      </div>
    </>
  );
}

/** Numbered pagination: {page, pageSize, total, onPage, onPageSize?, sizes?}. */
export function Pagination({ page, pageSize, total, onPage, onPageSize, sizes = [10, 25, 50], testId = "pagination" }) {
  const { t } = useLang();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const nums = [];
  for (let i = 1; i <= pages; i += 1) if (i === 1 || i === pages || Math.abs(i - page) <= 1) nums.push(i);
  const items = [];
  nums.forEach((n, i) => { if (i && n - nums[i - 1] > 1) items.push(`gap-${n}`); items.push(n); });
  const from = total ? (page - 1) * pageSize + 1 : 0;
  return (
    <nav className="pager" aria-label={t("commonPagination")} data-testid={testId}>
      <span className="muted" aria-live="polite">{t("commonRangeSummary", { from, to: Math.min(total, page * pageSize), total })}</span>
      {onPageSize && (
        <label className="pager-size">{t("commonRows")}
          <Select size="sm" value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))} options={sizes.map((n) => ({ value: n, label: String(n) }))} />
        </label>
      )}
      <button type="button" className="btn btn-ghost btn-sm btn-equal pager-btn" disabled={page <= 1} onClick={() => onPage(page - 1)} data-testid={`${testId}-prev`}>{t("commonPrevious")}</button>
      <span className="pager-pages">
        {items.map((n) => (typeof n === "string"
          ? <span key={n} className="pager-gap" aria-hidden="true">…</span>
          : <button key={n} type="button" className="pager-page" aria-current={n === page ? "page" : undefined} aria-label={t("commonPageN", { n })} onClick={() => onPage(n)}>{n}</button>))}
      </span>
      <button type="button" className="btn btn-ghost btn-sm btn-equal pager-btn" disabled={page >= pages} onClick={() => onPage(page + 1)} data-testid={`${testId}-next`}>{t("commonNext")}</button>
    </nav>
  );
}

export function FilterBar({ children, actions, testId }) {
  return (
    <div className="filter-bar" role="search" data-testid={testId}>
      {children}
      {actions && <div className="filter-spacer">{actions}</div>}
    </div>
  );
}

export function FormField({ label, hint, error, required, children, htmlFor, className }) {
  const auto = useId();
  const id = htmlFor || auto;
  const describedBy = [hint && `${id}-hint`, error && `${id}-err`].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cx("field", className)}>
      <label className="field-label" htmlFor={id}>{label}{required && <span className="req" aria-hidden="true">*</span>}</label>
      {typeof children === "function" ? children({ id, "aria-invalid": error ? "true" : undefined, "aria-describedby": describedBy, ...(required ? { required: true, "aria-required": "true" } : {}) }) : children}
      {hint && <span className="field-hint" id={`${id}-hint`}>{hint}</span>}
      {error && <span className="field-error" id={`${id}-err`}>{error}</span>}
    </div>
  );
}

/** Shared dropdown: custom accessible listbox (see Combobox) with the same props as the former native select. */
export function Select(props) { return <Combobox {...props} />; }

export function Hint({ children }) {
  return <p className="hint">{children}</p>;
}

function SkeletonImpl({ lines = 3, height = 14, width = "100%", testId = "skeleton" }) {
  const { t } = useLang();
  return (
    <div className="skeleton-stack" aria-busy="true" data-testid={testId}>
      <span className="sr-only">{t("commonLoading")}</span>
      {Array.from({ length: lines }).map((_, i) => (
        <span key={i} className="skeleton" style={{ height, width: i === lines - 1 && lines > 1 ? "62%" : width }} />
      ))}
    </div>
  );
}

function ProgressBarImpl({ value = 0, max = 100, tone = "accent", label, showValue = true }) {
  const { t } = useLang();
  const pct = Math.max(0, Math.min(100, max ? (value / max) * 100 : 0));
  return (
    <div className={cx("progress", `tone-${tone}`)}>
      {(label || showValue) && <div className="progress-head"><span>{label}</span>{showValue && <span className="num">{Math.round(pct)}%</span>}</div>}
      <div className="progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label={label || t("commonProgress")}>
        <div className="progress-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function Tabs({ tabs, value, onChange, label, testId }) {
  const { t } = useLang();
  const onKey = (e, i) => {
    let n = null;
    if (e.key === "ArrowRight") n = (i + 1) % tabs.length;
    else if (e.key === "ArrowLeft") n = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") n = 0;
    else if (e.key === "End") n = tabs.length - 1;
    if (n === null) return;
    e.preventDefault();
    onChange(tabs[n].id);
    document.getElementById(`tab-${tabs[n].id}`)?.focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label={label ?? t("commonSections")} data-testid={testId}>
      {tabs.map((t, i) => (
        <button key={t.id} id={`tab-${t.id}`} role="tab" type="button" className="tab" aria-selected={value === t.id}
          aria-controls={value === t.id ? `tabpanel-${t.id}` : undefined}
          tabIndex={value === t.id ? 0 : -1} onClick={() => onChange(t.id)} onKeyDown={(e) => onKey(e, i)} data-testid={t.testId || `tab-${t.id}`}>
          {t.label}{t.count !== undefined && t.count !== null && <span className="count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Stepper({ steps, current = 0 }) {
  const { t } = useLang();
  return (
    <ol className="stepper" aria-label={t("commonProgress")}>

      {steps.map((s, i) => {
        const st = i < current ? "done" : i === current ? "current" : "todo";
        const item = typeof s === "string" ? { label: s } : s;
        return (
          <li key={item.label} className={cx("step", st)} aria-current={st === "current" ? "step" : undefined}>
            <span className="step-dot">{st === "done" ? <CheckCircle2 size={16} aria-hidden="true" /> : i + 1}</span>
            <span className="step-label">{item.label}</span>
            {st === "done" && <span className="sr-only">{t("pillCOMPLETED")}</span>}
            {item.description && <span className="step-desc">{item.description}</span>}
          </li>
        );
      })}
    </ol>
  );
}

export function Timeline({ items }) {
  return (
    <ol className="timeline">
      {items.map((it, i) => (
        <li key={it.id ?? i} className={cx("timeline-item", it.tone && `tone-${it.tone}`)}>
          <div className="timeline-title">{it.title}</div>
          {it.meta && <div className="timeline-meta">{it.meta}</div>}
          {it.body && <div className="timeline-body">{it.body}</div>}
        </li>
      ))}
    </ol>
  );
}

export function Breadcrumbs({ items }) {
  const { t } = useLang();
  return (
    <nav className="breadcrumbs" aria-label={t("commonBreadcrumb")} data-testid="breadcrumbs">

      <ol>
        {items.map((it, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${it.label}-${i}`}>
              {it.to && !last ? <Link to={it.to}>{it.label}</Link> : <span aria-current={last ? "page" : undefined}>{it.label}</span>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function IconButton({ icon: Icon, label, small = false, ...props }) {
  return (
    <button type="button" className={cx("icon-btn", small && "sm")} aria-label={label} title={label} {...props}>
      <Icon size={small ? 14 : 17} aria-hidden="true" />
    </button>
  );
}

/* ---- Modal / Drawer: focus-trapped, Esc closes, restores focus ---- */
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const DIALOG_STACK = [];
function useDialog(open, onClose, ref) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.activeElement;
    const node = ref.current;
    const first = node?.querySelector("[data-autofocus]") || node?.querySelector(".modal-body " + FOCUSABLE.split(", ").join(", .modal-body ")) || node;
    first?.focus();
    DIALOG_STACK.push(node);
    document.getElementById("root")?.setAttribute("inert", "");
    const bodyOverflow = document.body.style.overflow;
    const htmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    const onKey = (e) => {
      if (DIALOG_STACK[DIALOG_STACK.length - 1] !== node) return; // only the top-most dialog handles keys
      if (e.key === "Escape") { e.stopPropagation(); closeRef.current?.(); return; }
      if (e.key !== "Tab" || !node) return;
      const items = Array.from(node.querySelectorAll(FOCUSABLE));
      if (!items.length) { e.preventDefault(); return; }
      const a = items[0];
      const z = items[items.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      const at = DIALOG_STACK.indexOf(node);
      if (at >= 0) DIALOG_STACK.splice(at, 1);
      if (!DIALOG_STACK.length) document.getElementById("root")?.removeAttribute("inert");
      document.body.style.overflow = bodyOverflow;
      document.documentElement.style.overflow = htmlOverflow;
      if (prev && prev.focus) prev.focus();
    };
  }, [open, ref]);
}

function DialogShell({ open, onClose, title, children, footer, size, testId, drawer }) {
  const { t } = useLang();
  const ref = useRef(null);
  const titleId = useId();
  useDialog(open, onClose, ref);
  if (!open) return null;
  return createPortal(
    <div className={cx("overlay", drawer && "drawer-host")} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div ref={ref} className={cx(drawer ? "drawer" : "modal", size)} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} data-testid={testId}>
        <div className="modal-head">
          <h2 className="modal-title" id={titleId}>{title}</h2>
          <IconButton icon={X} label={t("close")} small onClick={onClose} data-testid={testId ? `${testId}-close` : undefined} />
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

export function Modal(props) { return <DialogShell {...props} />; }
export function Drawer(props) { return <DialogShell {...props} drawer />; }

export function ConfirmDialog({ open, title, message, confirmLabel, cancelLabel, danger = false, busy = false, onConfirm, onCancel, testId = "confirm-dialog" }) {
  const { t } = useLang();
  return (
    <Modal open={open} onClose={onCancel} title={title ?? t("commonPleaseConfirm")} size="sm" testId={testId}
      footer={(
        <>
          <button type="button" className="btn btn-ghost" onClick={onCancel} data-testid={`${testId}-cancel`}>{cancelLabel ?? t("commonCancel")}</button>
          <button type="button" className={cx("btn", danger ? "btn-danger" : "btn-primary")} disabled={busy} onClick={onConfirm} data-testid={`${testId}-confirm`} data-autofocus>{confirmLabel ?? t("commonConfirm")}</button>
        </>
      )}>
      <div>{message}</div>
    </Modal>
  );
}

/* ---- Toasts ---- */
const ToastContext = createContext(null);
const TOAST_ICON = { ok: CheckCircle2, error: AlertTriangle, warn: AlertTriangle, info: Info };

function ToastItem({ item, paused, dismiss, label }) {
  const Icon = TOAST_ICON[item.tone] || Info;
  useEffect(() => {
    if (paused || !item.duration) return undefined;
    const h = setTimeout(() => dismiss(item.id), item.duration);
    return () => clearTimeout(h);
  }, [paused, item.duration, item.id, dismiss]);
  return (
    <div className={cx("toast", `tone-${item.tone}`)} role={item.tone === "error" ? "alert" : "status"} data-testid="toast">
      <Icon size={18} aria-hidden="true" />
      <div className="toast-msg">{item.title && <strong>{item.title}</strong>}{item.message}</div>
      <button type="button" className="toast-x" aria-label={label} onClick={() => dismiss(item.id)}><X size={14} /></button>
    </div>
  );
}

export function ToastProvider({ children }) {
  const { t: trUi } = useLang();
  const [items, setItems] = useState([]);
  const [paused, setPaused] = useState(false);
  const seq = useRef(0);
  const dismiss = useCallback((id) => setItems((xs) => xs.filter((x) => x.id !== id)), []);
  // duration: ms, or 0/null = stays until dismissed (errors). Timers pause while the pointer or keyboard focus is inside the region.
  const push = useCallback((message, opts = {}) => {
    const id = ++seq.current;
    const duration = opts.duration !== undefined ? opts.duration : opts.tone === "error" ? 0 : 8000;
    setItems((xs) => [...xs, { id, message, tone: opts.tone || "info", title: opts.title, duration }]);
    return id;
  }, []);
  const api = useMemo(() => ({
    push,
    dismiss,
    success: (m, o) => push(m, { ...o, tone: "ok" }),
    error: (m, o) => push(m, { ...o, tone: "error" }),
    warn: (m, o) => push(m, { ...o, tone: "warn" }),
    info: (m, o) => push(m, { ...o, tone: "info" }),
  }), [push, dismiss]);
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toast-region" data-testid="toast-region" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
        {items.map((it) => <ToastItem key={it.id} item={it} paused={paused} dismiss={dismiss} label={trUi("commonDismissNotification")} />)}
      </div>
    </ToastContext.Provider>
  );
}

const NOOP_TOAST = { push: () => 0, dismiss: () => {}, success: () => 0, error: () => 0, warn: () => 0, info: () => 0 };
export function useToast() {
  return useContext(ToastContext) || NOOP_TOAST;
}


/* ==========================================================================
   Round 2 primitives
   ========================================================================== */

/** Button with loading state. variant: primary|secondary|ghost|danger; size: sm|md|lg. */
export function Button({ variant = "primary", size = "md", loading = false, icon: Icon, children, className, disabled, type = "button", ...props }) {
  return (
    <button type={type} className={cx("btn", `btn-${variant}`, size !== "md" && `btn-${size}`, className)} disabled={disabled || loading} aria-busy={loading || undefined} {...props}>
      {loading ? <Loader2 size={15} className="btn-spin" aria-hidden="true" /> : Icon && <Icon size={15} aria-hidden="true" />}
      {children}
    </button>
  );
}

export function Switch({ checked, onChange, label, disabled, id, testId, ...props }) {
  const auto = useId();
  return (
    <label className="switch" htmlFor={id || auto}>
      <input id={id || auto} type="checkbox" role="switch" checked={!!checked} disabled={disabled} onChange={(e) => onChange?.(e.target.checked, e)} data-testid={testId} {...props} />
      <span className="switch-track" aria-hidden="true" />
      {label && <span>{label}</span>}
    </label>
  );
}

const CALLOUT_ICON = { info: Info, warn: AlertTriangle, error: OctagonAlert, success: CheckCircle2 };
/** tone: info|warn|error|success. error -> role=alert, others role=status (polite). */
export function Callout({ tone = "info", title, children, testId, className }) {
  const Icon = CALLOUT_ICON[tone] || Info;
  return (
    <div className={cx("callout", tone, className)} role={tone === "error" ? "alert" : "status"} data-testid={testId}>
      <Icon size={18} aria-hidden="true" />
      <div className="callout-body">{title && <strong className="callout-title">{title}</strong>}{children}</div>
    </div>
  );
}

/** items: [{label, value}] or children <dt>/<dd>. stacked: label above value. */
export function KeyValue({ items, stacked = false, children, className, testId }) {
  return (
    <dl className={cx("kv", stacked && "stacked", className)} data-testid={testId}>
      {items ? items.map((it, i) => (
        <KVRow key={it.id ?? i} label={it.label} value={it.value} />
      )) : children}
    </dl>
  );
}
function KVRow({ label, value }) {
  return <><dt>{label}</dt><dd>{value ?? "—"}</dd></>;
}

/** GOV.UK error summary. errors: [{id (field id), message}]. Focuses itself when `errors` becomes non-empty. */
export function FormErrorSummary({ errors = [], title, testId = "form-error-summary" }) {
  const { t } = useLang();
  const ref = useRef(null);
  const count = errors.length;
  useEffect(() => { if (count) ref.current?.focus(); }, [count]);
  if (!count) return null;
  const go = (e, id) => {
    const el = document.getElementById(id);
    if (!el) return;
    e.preventDefault();
    el.scrollIntoView({ block: "center" });
    el.focus();
  };
  return (
    <div ref={ref} className="error-summary" role="alert" tabIndex={-1} aria-labelledby="error-summary-title" data-testid={testId}>
      <h2 id="error-summary-title">{title ?? t("commonErrorSummaryDefault")}</h2>
      <ul>{errors.map((er) => <li key={er.id}><a href={`#${er.id}`} onClick={(e) => go(e, er.id)}>{er.message}</a></li>)}</ul>
    </div>
  );
}

export function SkeletonCard({ lines = 3 }) {
  return <div className="skeleton-card" aria-hidden="true"><span className="skeleton" style={{ height: 12, width: "40%" }} /><span className="skeleton" style={{ height: 30, width: "60%" }} />{lines > 2 && <span className="skeleton" style={{ height: 12, width: "80%" }} />}</div>;
}
export function SkeletonStatGrid({ count = 4 }) {
  const { t } = useLang();
  return <div className="skeleton-grid" aria-busy="true"><span className="sr-only">{t("commonLoading")}</span>{Array.from({ length: count }).map((_, i) => <SkeletonCard key={i} />)}</div>;
}
export function SkeletonTable({ rows = 6, cols = 5 }) {
  const { t } = useLang();
  const tpl = { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` };
  return (
    <div className="skeleton-table" aria-busy="true" data-testid="skeleton-table">
      <span className="sr-only">{t("commonLoading")}</span>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="skeleton-row" style={tpl}>{Array.from({ length: cols }).map((__, c) => <span key={c} className="skeleton" style={{ height: 14, width: c === 0 ? "70%" : "90%" }} />)}</div>
      ))}
    </div>
  );
}

/* ---- Tooltip: shows on hover + keyboard focus, Esc dismisses, linked via aria-describedby ---- */
export function Tooltip({ label, children, placement = "top" }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span className="tooltip-wrap" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
      onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}>
      <span aria-describedby={open ? id : undefined} style={{ display: "inline-flex" }}>{children}</span>
      {open && <span role="tooltip" id={id} className={cx("tooltip", placement === "bottom" && "bottom")}>{label}</span>}
    </span>
  );
}

/* ---- Popover: anchored, flips near viewport edges, Esc / click-outside close, focus management ---- */
/**
 * <Popover open onClose anchorRef placement="bottom-end"|"bottom-start"|"top-end"|"top-start" label="Account menu" role="dialog"|"menu">
 * Focus moves to the first [data-autofocus]/focusable child on open and returns to the anchor on close. Tab leaves and closes.
 */
export function Popover({ open, onClose, anchorRef, placement = "bottom-end", label, role = "dialog", children, className, testId }) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const [pos, setPos] = useState({ top: -9999, left: -9999 });
  const place = useCallback(() => {
    const a = anchorRef?.current?.getBoundingClientRect();
    const n = ref.current;
    if (!a || !n) return;
    const w = n.offsetWidth;
    const h = n.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let [v, hz] = placement.split("-");
    if (v === "bottom" && a.bottom + 8 + h > vh && a.top - 8 - h > 0) v = "top";
    else if (v === "top" && a.top - 8 - h < 0 && a.bottom + 8 + h <= vh) v = "bottom";
    let left = hz === "end" ? a.right - w : a.left;
    left = Math.max(8, Math.min(left, vw - w - 8));
    const top = v === "bottom" ? a.bottom + 8 : Math.max(8, a.top - 8 - h);
    setPos({ top, left });
  }, [anchorRef, placement]);
  useLayoutEffect(() => { if (open) place(); }, [open, place, children]);
  useEffect(() => {
    if (!open) return undefined;
    const anchor = anchorRef?.current;
    const node = ref.current;
    const first = node?.querySelector("[data-autofocus]") || node?.querySelector(FOCUSABLE) || node;
    first?.focus({ preventScroll: true });
    const onDown = (e) => { if (!node?.contains(e.target) && !anchor?.contains(e.target)) closeRef.current?.(); };
    const onKey = (e) => {
      if (e.key === "Escape") { e.stopPropagation(); closeRef.current?.(); anchor?.focus?.(); }
      else if (e.key === "Tab" && role !== "menu") {
        const items = Array.from(node.querySelectorAll(FOCUSABLE));
        if (!items.length) return;
        const a = items[0]; const z = items[items.length - 1];
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
        else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
      } else if (e.key === "Tab") { closeRef.current?.(); }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, anchorRef, place, role]);
  if (!open) return null;
  return (
    createPortal(<div ref={ref} className={cx("popover", className)} style={pos} role={role} aria-label={label} tabIndex={-1} data-testid={testId}>{children}</div>, document.body)
  );
}

/** Menu: arrow/Home/End navigation over MenuItem children. Use inside <Popover role="menu">. */
export function Menu({ children, label, onClose }) {
  const ref = useRef(null);
  const onKey = (e) => {
    const items = Array.from(ref.current.querySelectorAll('[role="menuitem"]:not([aria-disabled="true"])'));
    const i = items.indexOf(document.activeElement);
    let n = null;
    if (e.key === "ArrowDown") n = items[(i + 1) % items.length];
    else if (e.key === "ArrowUp") n = items[(i - 1 + items.length) % items.length];
    else if (e.key === "Home") n = items[0];
    else if (e.key === "End") n = items[items.length - 1];
    if (n) { e.preventDefault(); n.focus(); }
  };
  return <div ref={ref} className="menu" role="presentation" aria-label={label} onKeyDown={onKey} onClick={(e) => { if (e.target.closest?.('[role="menuitem"]')) onClose?.(); }}>{children}</div>;
}
export function MenuItem({ icon: Icon, children, to, href, danger, disabled, onClick, testId, ...props }) {
  const cls = cx("menu-item", danger && "danger");
  const common = { role: "menuitem", className: cls, "aria-disabled": disabled || undefined, "data-testid": testId, tabIndex: -1, ...props };
  const body = <>{Icon && <Icon size={16} aria-hidden="true" />}{children}</>;
  if (to) return <Link to={to} {...common}>{body}</Link>;
  if (href) return <a href={href} {...common}>{body}</a>;
  return <button type="button" {...common} onClick={disabled ? undefined : onClick}>{body}</button>;
}
export function MenuSeparator() { return <hr className="menu-sep" />; }
export function MenuLabel({ children }) { return <div className="menu-label">{children}</div>; }

/* ---- Combobox: accessible custom select (APG select-only combobox + optional filter); popup is portalled + position:fixed ---- */
function nodeText(n) {
  if (n == null || typeof n === "boolean") return "";
  if (typeof n === "string" || typeof n === "number") return String(n);
  if (Array.isArray(n)) return n.map(nodeText).join("");
  return nodeText(n.props?.children);
}
function normaliseOptions(options, children) {
  if (options) return options.map((o) => (typeof o === "string" || typeof o === "number" ? { value: String(o), label: String(o) } : { value: o.value, label: o.label ?? String(o.value), disabled: o.disabled, group: o.group }));
  const out = [];
  const walk = (nodes, group) => {
    (Array.isArray(nodes) ? nodes : [nodes]).forEach((c) => {
      if (Array.isArray(c)) { walk(c, group); return; }
      if (!c || !c.props) return;
      if (c.type === "option") { const label = nodeText(c.props.children); out.push({ value: c.props.value ?? label, label, disabled: c.props.disabled, group }); }
      else if (c.type === "optgroup") walk(c.props.children, c.props.label);
      else if (c.props.children) walk(c.props.children, group);
    });
  };
  walk(children);
  return out;
}

/**
 * Same props as the old native <Select> (options, children <option>/<optgroup>, placeholder, value, onChange(e) with e.target.value/name/id,
 * disabled, id, name, aria-*, data-testid on the trigger) plus: size "sm"|"md", clearable, searchable (default: auto when > 10 options), emptyText.
 */
export function Combobox({ options, children, placeholder, value, onChange, disabled, id, name, size, clearable = false, searchable, emptyText, className, style, required, "data-testid": testId, multiple, ...aria }) {
  const { t } = useLang();
  const uid = useId();
  const all = useMemo(() => {
    const base = normaliseOptions(options, children);
    return placeholder !== undefined && !base.some((o) => String(o.value) === "") ? [{ value: "", label: placeholder, placeholder: true }, ...base] : base;
  }, [options, children, placeholder]);
  const canSearch = searchable ?? all.length > 10;
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState(null);
  const root = useRef(null);
  const trigger = useRef(null);
  const search = useRef(null);
  const listRef = useRef(null);
  const popRef = useRef(null);
  const typed = useRef({ s: "", t: 0 });
  const shown = useMemo(() => (q ? all.filter((o) => String(o.label).toLowerCase().includes(q.toLowerCase())) : all), [all, q]);
  const cur = all.find((o) => String(o.value) === String(value ?? ""));
  const showPlaceholder = !cur || cur.placeholder;
  const text = showPlaceholder ? (placeholder ?? t("commonSelect")) : cur.label;
  const emit = (v) => { const val = String(v); onChange?.({ target: { value: val, name, id }, currentTarget: { value: val, name, id }, type: "change" }); };

  const place = useCallback(() => {
    const r = trigger.current?.getBoundingClientRect();
    if (!r) return;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    if (vw < 640) { setPos({ sheet: true }); return; }
    const width = Math.min(Math.max(r.width, 200), vw - 16);
    const left = Math.min(Math.max(8, r.left), vw - 8 - width);
    const below = vh - r.bottom - 12;
    const above = r.top - 12;
    const want = Math.min(320, (canSearch ? 52 : 0) + all.length * 40 + 8);
    const up = below < Math.min(want, 220) && above > below;
    const room = up ? above : below;
    setPos({ left, width, up, maxH: Math.min(320, Math.max(room, 96)), ...(up ? { bottom: vh - r.top + 6 } : { top: r.bottom + 6 }) });
  }, [all.length, canSearch]);

  const doOpen = () => {
    if (disabled) return;
    setQ("");
    const idx = all.findIndex((o) => String(o.value) === String(value ?? ""));
    setActive(idx >= 0 ? idx : Math.max(0, all.findIndex((o) => !o.disabled)));
    setOpen(true);
  };
  const doClose = (refocus = true) => { setOpen(false); if (refocus) trigger.current?.focus(); };
  const choose = (o) => { if (!o || o.disabled) return; emit(o.value); doClose(); };
  useLayoutEffect(() => {
    if (!open) { setPos(null); return undefined; }
    place();
    const onMove = (e) => { if (e.target && popRef.current?.contains?.(e.target)) return; place(); };
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", place);
    return () => { window.removeEventListener("scroll", onMove, true); window.removeEventListener("resize", place); };
  }, [open, place]);
  useEffect(() => { if (open && pos && canSearch) search.current?.focus({ preventScroll: true }); }, [open, !!pos, canSearch]);
  useEffect(() => {
    const list = listRef.current;
    const el = open && list?.querySelector('[data-active="true"]');
    if (!el) return;
    if (el.offsetTop < list.scrollTop) list.scrollTop = el.offsetTop;
    else if (el.offsetTop + el.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = el.offsetTop + el.offsetHeight - list.clientHeight;
  }, [open, active, !!pos]);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!root.current?.contains(e.target) && !popRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);
  const onBlur = (e) => { if (open && !popRef.current?.contains(e.relatedTarget) && e.relatedTarget !== trigger.current) setOpen(false); };

  const move = (d) => {
    if (!shown.length) return;
    let i = active;
    for (let k = 0; k < shown.length; k += 1) { i = (i + d + shown.length) % shown.length; if (!shown[i].disabled) break; }
    setActive(i);
  };
  const typeahead = (key) => {
    const now = Date.now();
    typed.current = { s: now - typed.current.t > 600 ? key : typed.current.s + key, t: now };
    return typed.current.s.toLowerCase();
  };
  const onKey = (e) => {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); doOpen(); }
      else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const s = typeahead(e.key);
        const hit = all.find((o) => !o.disabled && String(o.label).toLowerCase().startsWith(s));
        if (hit) emit(hit.value);
      }
      return;
    }
    if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
    else if (e.key === "Home" && !canSearch) { e.preventDefault(); setActive(Math.max(0, shown.findIndex((o) => !o.disabled))); }
    else if (e.key === "End" && !canSearch) { e.preventDefault(); let i = shown.length - 1; while (i > 0 && shown[i].disabled) i -= 1; setActive(Math.max(0, i)); }
    else if (e.key === "Enter") { e.preventDefault(); choose(shown[active]); }
    else if (e.key === " " && !canSearch) { e.preventDefault(); choose(shown[active]); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); doClose(); }
    else if (e.key === "Tab") { doClose(); }
    else if (e.key.length === 1 && !canSearch && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const s = typeahead(e.key);
      const i = shown.findIndex((o) => !o.disabled && String(o.label).toLowerCase().startsWith(s));
      if (i >= 0) setActive(i);
    }
  };
  const listId = `${uid}-list`;
  const optId = (i) => `${uid}-opt-${i}`;
  const comboProps = { role: "combobox", "aria-expanded": open, "aria-controls": open ? listId : undefined, "aria-activedescendant": open && shown[active] ? optId(active) : undefined };
  const popStyle = pos && !pos.sheet ? { left: pos.left, width: pos.width, maxHeight: pos.maxH, ...(pos.up ? { bottom: pos.bottom } : { top: pos.top }) } : undefined;
  return (
    <div className={cx("cbx", size === "sm" && "sm", clearable && "clearable", className)} data-open={open} ref={root} style={style}>
      <button ref={trigger} type="button" id={id} className="cbx-trigger" disabled={disabled} aria-haspopup="listbox" aria-required={required ? "true" : undefined} data-testid={testId}
        {...(canSearch ? { "aria-expanded": open } : comboProps)} {...aria}
        onClick={() => (open ? doClose() : doOpen())} onKeyDown={onKey} onBlur={onBlur}>
        <span className={cx("cbx-value", showPlaceholder && "placeholder")} title={String(text)}>{text}</span>
        <span className="cbx-icons">
          {clearable && !showPlaceholder && !disabled && (
            <span role="button" tabIndex={-1} className="cbx-clear" aria-label={t("commonClearSelection")} onClick={(e) => { e.stopPropagation(); emit(""); }}><X size={14} aria-hidden="true" /></span>
          )}
          <ChevronDown size={16} className="cbx-chev" aria-hidden="true" />
        </span>
      </button>
      {name && <input type="hidden" name={name} value={value ?? ""} />}
      {required && !disabled && <input className="cbx-req" tabIndex={-1} aria-hidden="true" required value={value ?? ""} onChange={() => {}} onFocus={() => trigger.current?.focus()} />}
      {open && pos && createPortal(
        <>
          {pos.sheet && <div className="cbx-scrim" aria-hidden="true" />}
          <div ref={popRef} className={cx("cbx-pop", pos.up && "up", pos.sheet && "sheet")} style={popStyle} data-testid={testId ? `${testId}-popup` : undefined}
            onMouseDown={(e) => { if (e.target.tagName !== "INPUT") e.preventDefault(); }}>
            {canSearch && (
              <div className="cbx-search">
                <input ref={search} type="text" value={q} placeholder={t("commonSearchDots")} aria-label={t("commonFilterOptions")} autoComplete="off" onChange={(e) => { setQ(e.target.value); setActive(0); }} onKeyDown={onKey} onBlur={onBlur} {...comboProps} />
              </div>
            )}
            <ul ref={listRef} id={listId} role="listbox" className="cbx-list" aria-label={aria["aria-label"]}>
              {shown.flatMap((o, i) => {
                const sel = String(o.value) === String(value ?? "");
                const row = (
                  <li key={`${o.value}-${i}`} id={optId(i)} role="option" className="cbx-opt" aria-selected={sel} aria-disabled={o.disabled || undefined} title={String(o.label)}
                    data-active={i === active} onMouseMove={() => i !== active && !o.disabled && setActive(i)} onClick={() => choose(o)}>
                    <span className="lbl">{o.label}</span>
                    {sel && <Check size={16} aria-hidden="true" />}
                  </li>
                );
                return o.group && o.group !== shown[i - 1]?.group ? [<li key={`g-${o.group}-${i}`} role="presentation" className="cbx-group">{o.group}</li>, row] : [row];
              })}
              {!shown.length && <li className="cbx-empty" role="presentation">{emptyText ?? t("noResults")}</li>}
            </ul>
          </div>
        </>,
        document.body
      )}
    </div>
  );
}

// Pure presentational components are memoised so large lists/tables skip re-rendering unchanged cells.
export const Money = memo(MoneyImpl);
export const MoneyCompact = memo(MoneyCompactImpl);
export { formatINRCompact, formatINRFull };
export const Tag = memo(TagImpl);
export const Pager = memo(PagerImpl);
export const StatCard = memo(StatCardImpl);
export const Badge = memo(BadgeImpl);
export const RiskBadge = memo(RiskBadgeImpl);
export const StatusPill = memo(StatusPillImpl);
export const Skeleton = memo(SkeletonImpl);
export const ProgressBar = memo(ProgressBarImpl);
export const Empty = memo(EmptyImpl);

/** Thin indeterminate bar at the top of the viewport; shown while a list revalidates with previous data still visible. */
export function TopProgress({ active }) {
  const { t } = useLang();
  return active ? <div className="top-progress" role="progressbar" aria-label={t("commonUpdating")} data-testid="top-progress"><span /></div> : null;
}
