import { Loader2 } from "lucide-react";

const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function Money({ value, testId }) {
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

export function Tag({ children, tone = "neutral", testId }) {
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

export function Empty({ title, children, testId = "empty-state" }) {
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

export function Pager({ meta, onPage }) {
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
