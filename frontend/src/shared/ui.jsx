import { createContext, memo, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Info, Loader2, X } from "lucide-react";

export { AppFooter, BrandMark, SkylineFooter } from "./Footer";

const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });

function MoneyImpl({ value, testId }) {
  if (value === null || value === undefined) return <span className="muted" data-testid={testId}>Not recorded</span>;
  return <span className="num" data-testid={testId}>{money.format(String(value))}</span>;
}

export function formatDate(v) {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatDateTime(v) {
  if (!v) return "—";
  return new Date(v).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export const humanize = (s) => (s ? String(s).replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : "—");

function TagImpl({ children, tone = "neutral", testId }) {
  return <span className={`tag tag-${tone}`} data-testid={testId}>{children}</span>;
}

export function Spinner({ label = "Loading" }) {
  return <div className="spinner" data-testid="loading-indicator"><Loader2 size={16} className="spin" /> {label}…</div>;
}

export function ErrorNote({ error, testId = "error-note" }) {
  if (!error) return null;
  return (
    <div className="error-note" role="alert" data-testid={testId}>
      <strong>{error.code}</strong> — {error.message}
      {error.details?.length > 0 && (
        <ul>{error.details.map((d, i) => <li key={i}>{d.field ? `${d.field}: ` : ""}{d.message}</li>)}</ul>
      )}
      {error.requestId && <div className="mono small muted">Request {error.requestId}</div>}
    </div>
  );
}

function EmptyImpl({ title, children, testId = "empty-state" }) {
  return (
    <div className="empty" data-testid={testId}>
      <p className="empty-title">{title}</p>
      {children && <p className="muted">{children}</p>}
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
  if (!meta) return null;
  const pages = Math.max(1, Math.ceil(meta.total / meta.page_size));
  return (
    <div className="pager" data-testid="pager">
      <span className="muted">{meta.total} records · page {meta.page} of {pages}</span>
      <button className="btn btn-ghost" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)} data-testid="pager-prev">Previous</button>
      <button className="btn btn-ghost" disabled={meta.page >= pages} onClick={() => onPage(meta.page + 1)} data-testid="pager-next">Next</button>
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
  const key = String(band || "NOT_ASSESSED").toUpperCase();
  return (
    <span className={`badge risk-badge risk-${key.toLowerCase()}`} data-testid={testId} title="Risk signal band (requires human verification)">
      {BAND_LABELS[key] || humanize(key)}
    </span>
  );
}

const STATUS_TONES = { ACTIVE: "ok", APPROVED: "ok", COMPLETED: "ok", CONFIRMED: "ok", CLOSED: "info", OPEN: "info", PENDING: "warn", DRAFT: "neutral", PREVIEWED: "info", REJECTED: "error", FAILED: "error", FLAGGED: "warn" };
function StatusPillImpl({ status, tone, children, testId }) {
  const t = tone || STATUS_TONES[String(status || "").toUpperCase()] || "neutral";
  return <span className={cx("status-pill", `tone-${t}`)} data-testid={testId}>{children || humanize(status)}</span>;
}

export function DataTable({ children, tall = false, sticky = false, caption, compact = false, className, testId }) {
  return (
    <div className={cx("table-wrap", tall && "tall", sticky && "sticky")} data-testid={testId} tabIndex={0} role="region" aria-label={caption || "Data table"}>
      <table className={cx("table", compact && "compact", className)}>
        {caption && <caption className="sr-only">{caption}</caption>}
        {children}
      </table>
    </div>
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
  const describedBy = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  return (
    <div className={cx("field", className)}>
      <label className="field-label" htmlFor={id}>{label}{required && <span className="req" aria-hidden="true">*</span>}</label>
      {typeof children === "function" ? children({ id, "aria-invalid": error ? "true" : undefined, "aria-describedby": describedBy }) : children}
      {hint && !error && <span className="field-hint" id={`${id}-hint`}>{hint}</span>}
      {error && <span className="field-error" id={`${id}-err`} role="alert">{error}</span>}
    </div>
  );
}

export function Select({ options, children, placeholder, ...props }) {
  return (
    <select {...props}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options
        ? options.map((o) => (typeof o === "string" ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>))
        : children}
    </select>
  );
}

export function Hint({ children }) {
  return <p className="hint">{children}</p>;
}

function SkeletonImpl({ lines = 3, height = 14, width = "100%", testId = "skeleton" }) {
  return (
    <div className="skeleton-stack" aria-busy="true" aria-live="polite" data-testid={testId}>
      <span className="sr-only">Loading</span>
      {Array.from({ length: lines }).map((_, i) => (
        <span key={i} className="skeleton" style={{ height, width: i === lines - 1 && lines > 1 ? "62%" : width }} />
      ))}
    </div>
  );
}

function ProgressBarImpl({ value = 0, max = 100, tone = "accent", label, showValue = true }) {
  const pct = Math.max(0, Math.min(100, max ? (value / max) * 100 : 0));
  return (
    <div className={cx("progress", `tone-${tone}`)}>
      {(label || showValue) && <div className="progress-head"><span>{label}</span>{showValue && <span className="num">{Math.round(pct)}%</span>}</div>}
      <div className="progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label={label || "Progress"}>
        <div className="progress-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function Tabs({ tabs, value, onChange, label = "Sections", testId }) {
  const onKey = (e, i) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const n = (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    onChange(tabs[n].id);
    document.getElementById(`tab-${tabs[n].id}`)?.focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label={label} data-testid={testId}>
      {tabs.map((t, i) => (
        <button key={t.id} id={`tab-${t.id}`} role="tab" type="button" className="tab" aria-selected={value === t.id}
          tabIndex={value === t.id ? 0 : -1} onClick={() => onChange(t.id)} onKeyDown={(e) => onKey(e, i)} data-testid={t.testId || `tab-${t.id}`}>
          {t.label}{t.count !== undefined && t.count !== null && <span className="count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Stepper({ steps, current = 0 }) {
  return (
    <ol className="stepper" aria-label="Progress">
      {steps.map((s, i) => {
        const st = i < current ? "done" : i === current ? "current" : "todo";
        const item = typeof s === "string" ? { label: s } : s;
        return (
          <li key={item.label} className={cx("step", st)} aria-current={st === "current" ? "step" : undefined}>
            <span className="step-dot">{st === "done" ? <CheckCircle2 size={16} aria-hidden="true" /> : i + 1}</span>
            <span className="step-label">{item.label}</span>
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
  return (
    <nav className="breadcrumbs" aria-label="Breadcrumb" data-testid="breadcrumbs">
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

function useDialog(open, onClose, ref) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.activeElement;
    const node = ref.current;
    const first = node?.querySelector("[data-autofocus]") || node?.querySelector(".modal-body " + FOCUSABLE.split(", ").join(", .modal-body ")) || node;
    first?.focus();
    const bodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e) => {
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
      document.body.style.overflow = bodyOverflow;
      if (prev && prev.focus) prev.focus();
    };
  }, [open, ref]);
}

function DialogShell({ open, onClose, title, children, footer, size, testId, drawer }) {
  const ref = useRef(null);
  const titleId = useId();
  useDialog(open, onClose, ref);
  if (!open) return null;
  return (
    <div className={cx("overlay", drawer && "drawer-host")} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div ref={ref} className={cx(drawer ? "drawer" : "modal", size)} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} data-testid={testId}>
        <div className="modal-head">
          <h2 className="modal-title" id={titleId}>{title}</h2>
          <IconButton icon={X} label="Close" small onClick={onClose} data-testid={testId ? `${testId}-close` : undefined} />
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Modal(props) { return <DialogShell {...props} />; }
export function Drawer(props) { return <DialogShell {...props} drawer />; }

export function ConfirmDialog({ open, title = "Please confirm", message, confirmLabel = "Confirm", cancelLabel = "Cancel", danger = false, busy = false, onConfirm, onCancel, testId = "confirm-dialog" }) {
  return (
    <Modal open={open} onClose={onCancel} title={title} size="sm" testId={testId}
      footer={(
        <>
          <button type="button" className="btn btn-ghost" onClick={onCancel} data-testid={`${testId}-cancel`}>{cancelLabel}</button>
          <button type="button" className={cx("btn", danger ? "btn-danger" : "btn-primary")} disabled={busy} onClick={onConfirm} data-testid={`${testId}-confirm`} data-autofocus>{confirmLabel}</button>
        </>
      )}>
      <div>{message}</div>
    </Modal>
  );
}

/* ---- Toasts ---- */
const ToastContext = createContext(null);
const TOAST_ICON = { ok: CheckCircle2, error: AlertTriangle, warn: AlertTriangle, info: Info };

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const seq = useRef(0);
  const dismiss = useCallback((id) => setItems((xs) => xs.filter((x) => x.id !== id)), []);
  const push = useCallback((message, opts = {}) => {
    const id = ++seq.current;
    setItems((xs) => [...xs, { id, message, tone: opts.tone || "info", title: opts.title }]);
    setTimeout(() => dismiss(id), opts.duration ?? 5000);
    return id;
  }, [dismiss]);
  const api = useMemo(() => ({
    push,
    dismiss,
    success: (m, o) => push(m, { ...o, tone: "ok" }),
    error: (m, o) => push(m, { duration: 8000, ...o, tone: "error" }),
    warn: (m, o) => push(m, { ...o, tone: "warn" }),
    info: (m, o) => push(m, { ...o, tone: "info" }),
  }), [push, dismiss]);
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toast-region" aria-live="polite" aria-atomic="false" data-testid="toast-region">
        {items.map((t) => {
          const Icon = TOAST_ICON[t.tone] || Info;
          return (
            <div key={t.id} className={cx("toast", `tone-${t.tone}`)} role={t.tone === "error" ? "alert" : "status"} data-testid="toast">
              <Icon size={18} aria-hidden="true" />
              <div className="toast-msg">{t.title && <strong>{t.title}</strong>}{t.message}</div>
              <button type="button" className="toast-x" aria-label="Dismiss notification" onClick={() => dismiss(t.id)}><X size={14} /></button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

const NOOP_TOAST = { push: () => 0, dismiss: () => {}, success: () => 0, error: () => 0, warn: () => 0, info: () => 0 };
export function useToast() {
  return useContext(ToastContext) || NOOP_TOAST;
}


// Pure presentational components are memoised so large lists/tables skip re-rendering unchanged cells.
export const Money = memo(MoneyImpl);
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
  return active ? <div className="top-progress" role="progressbar" aria-label="Updating" data-testid="top-progress"><span /></div> : null;
}
