import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CheckCircle2, Clock, Compass, Info, Keyboard, RefreshCw, ShieldCheck, X } from "lucide-react";
import { useFetch } from "../../shared/hooks";
import { ROLE_LABELS, useCan, useMe } from "../../app/MeContext";
import { Skeleton } from "../../shared/ui";
import { ATTENTION, CHECKLISTS, LOOP, ROLE_SCOPE_COPY, ROLE_STEPS, TASKS } from "./homeConfig";
import GuidedDemo from "./GuidedDemo";
import { clearRecent, getRecent, rememberProject } from "./recent";
import "./home.css";

const firstName = (me) => {
  const raw = String(me?.display_name || me?.email || "").split("(")[0].trim();
  const base = raw.includes("@") ? raw.split("@")[0].replace(/[._-]+/g, " ") : raw;
  const word = base.split(/\s+/)[0] || "";
  return word ? word.charAt(0).toUpperCase() + word.slice(1) : "";
};

function scopeText(me) {
  const role = me?.role;
  if (role === "IMPLEMENTING_AGENCY") return me?.agency?.name ? `Works assigned to ${me.agency.name}` : "Works assigned to your agency";
  if (role === "PLATFORM_ADMIN") return "All users and settings (project details are metadata only)";
  const names = (me?.jurisdictions || []).map((j) => j.name).filter(Boolean);
  if (!names.length) return "No jurisdiction assigned yet";
  return `${role === "MP_OFFICE" ? "Constituency" : names.length > 1 ? "Districts" : "District"}: ${names.join(", ")}`;
}

/* ---- Attention ---------------------------------------------------------- */
function endpointFor(src) {
  if (src.kind === "list") return [src.path, src.params];
  if (src.kind === "summary") return ["/dashboard/summary", {}];
  if (src.kind === "users") return ["/admin/users", {}];
  return ["/risk-configs", {}];
}

function resolve(src, res) {
  if (src.kind === "list") return typeof res.meta?.total === "number" ? res.meta.total : null;
  if (!res.data) return null;
  if (src.kind === "summary") return src.pick(res.data);
  if (src.kind === "users") return Array.isArray(res.data) ? src.pick(res.data) : null;
  const active = Array.isArray(res.data) ? res.data.find((c) => c.is_active) : null;
  return active ? active.version : null;
}

function AttentionItem({ item }) {
  const [path, params] = endpointFor(item.src);
  const res = useFetch(path, params);
  const Icon = item.icon;
  const isConfig = item.src.kind === "config";
  const value = res.loading && !res.data ? undefined : res.error ? null : resolve(item.src, res);
  const failed = value === null;
  const zero = !isConfig && typeof value === "number" && value === 0 && !item.alertAtZero;
  const tone = failed ? "muted" : item.alertAtZero && value === 0 ? "error" : zero ? "ok" : item.tone;

  let body;
  if (value === undefined) body = <Skeleton height={20} width="70%" />;
  else if (failed) body = <span>Unavailable right now. We could not load this count, so none is shown.</span>;
  else if (isConfig) body = <span>Active scoring configuration: <strong className="home-num">{String(value)}</strong></span>;
  else body = <span><strong className="home-num">{value}</strong> {item.text(value)}</span>;

  return (
    <li className={`home-att tone-${tone}`} data-testid={`home-attention-${item.key}`}>
      <span className="home-att-icon" aria-hidden="true">{zero ? <CheckCircle2 size={20} /> : <Icon size={20} />}</span>
      <div className="home-att-text">{body}</div>
      {failed ? (
        <button type="button" className="btn btn-ghost btn-sm" onClick={res.reload}><RefreshCw size={14} aria-hidden="true" /> Retry</button>
      ) : value !== undefined && !zero ? (
        <Link className="btn btn-sm home-att-link" to={item.link}>{item.cta}<ArrowRight size={14} aria-hidden="true" /></Link>
      ) : null}
    </li>
  );
}

function Attention({ role }) {
  const items = ATTENTION[role];
  return (
    <section className="home-sec" aria-labelledby="home-attention-h" data-testid="home-attention">
      <h2 id="home-attention-h">What needs your attention</h2>
      <p className="home-sub">Counts come from live records in your scope. If a count cannot load, it says so instead of guessing.</p>
      {items ? <ul className="home-att-list">{items.map((it) => <AttentionItem key={it.key} item={it} />)}</ul>
        : <p className="home-empty">Nothing is set up for your account yet. Ask a Platform Administrator to assign you a role.</p>}
    </section>
  );
}

/* ---- Tasks -------------------------------------------------------------- */
function Tasks({ can }) {
  const tasks = TASKS.filter((t) => t.perm.every((p) => can(p)));
  return (
    <section className="home-sec" aria-labelledby="home-tasks-h" data-testid="home-tasks">
      <h2 id="home-tasks-h">Start a task</h2>
      <p className="home-sub">Only tasks your role allows are shown.</p>
      {tasks.length === 0 ? <p className="home-empty">No tasks are available for your account yet.</p> : (
        <ul className="home-tasks">
          {tasks.map((t) => {
            const Icon = t.icon;
            return (
              <li key={t.id}>
                <Link to={t.to} className="home-task" data-testid={`home-task-${t.id}`}>
                  <span className="home-task-icon" aria-hidden="true"><Icon size={22} /></span>
                  <span className="home-task-body">
                    <span className="home-task-title">{t.title}</span>
                    <span className="home-task-does">{t.does}</span>
                    <span className="home-task-steps"><Clock size={12} aria-hidden="true" /> {t.steps}</span>
                  </span>
                  <ArrowRight size={18} className="home-task-go" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/* ---- How it works -------------------------------------------------------- */
function Loop({ role }) {
  const cfg = ROLE_STEPS[role];
  const mine = new Set(cfg?.steps || []);
  return (
    <section className="home-sec" aria-labelledby="home-loop-h" data-testid="home-loop">
      <h2 id="home-loop-h">How it works</h2>
      <ol className="home-loop">
        {LOOP.map((s, i) => (
          <li key={s.label} className={mine.has(i) ? "mine" : ""} aria-current={mine.has(i) ? "step" : undefined}>
            <span className="home-loop-dot" aria-hidden="true">{i + 1}</span>
            <span className="home-loop-label">{s.label}{mine.has(i) && <span className="home-you"> (your step)</span>}</span>
            <span className="home-loop-desc">{s.desc}</span>
          </li>
        ))}
      </ol>
      {cfg && <p className="home-sub">{cfg.note}</p>}
      <p className="home-sub"><a href="/help#scoring">How scores work</a></p>
    </section>
  );
}

/* ---- Recent + checklist + tips ------------------------------------------ */
function Recent() {
  const [rows, setRows] = useState(() => getRecent());
  return (
    <section className="home-sec home-card" aria-labelledby="home-recent-h" data-testid="home-recent">
      <div className="home-card-head">
        <h2 id="home-recent-h">Recently viewed</h2>
        {rows.length > 0 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => { clearRecent(); setRows([]); }}>Clear</button>}
      </div>
      {rows.length === 0 ? <p className="home-empty">Projects you open will appear here, on this device only.</p> : (
        <ul className="home-recent">
          {rows.map((r) => (
            <li key={r.id}>
              <Link to={`/projects/${r.id}`} onClick={() => rememberProject({ id: r.id, title: r.title, source_id: r.source_id })}>
                <span className="home-recent-title">{r.title || r.source_id || r.id}</span>
                {r.source_id && <span className="home-recent-id">{r.source_id}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Checklist({ role }) {
  const items = CHECKLISTS[role] || [];
  const key = `mplads.home.checklist.v1.${role}`;
  const [st, setSt] = useState(() => {
    try { return JSON.parse(window.localStorage.getItem(key) || "{}"); } catch { return {}; }
  });
  useEffect(() => {
    try { window.localStorage.setItem(key, JSON.stringify(st)); } catch { /* ignore */ }
  }, [key, st]);
  if (!items.length) return null;
  const done = items.filter((_, i) => st.done?.[i]).length;
  if (st.dismissed) {
    return (
      <section className="home-sec home-card" aria-labelledby="home-check-h" data-testid="home-checklist">
        <h2 id="home-check-h">Getting started</h2>
        <p className="home-empty">Checklist hidden. <button type="button" className="home-linkbtn" onClick={() => setSt({ ...st, dismissed: false })}>Show it again</button></p>
      </section>
    );
  }
  return (
    <section className="home-sec home-card" aria-labelledby="home-check-h" data-testid="home-checklist">
      <div className="home-card-head">
        <h2 id="home-check-h">Getting started</h2>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSt({ ...st, dismissed: true })} aria-label="Dismiss getting started checklist"><X size={14} aria-hidden="true" /> Dismiss</button>
      </div>
      <p className="home-sub" aria-live="polite">{done} of {items.length} done</p>
      <ul className="home-check">
        {items.map((label, i) => (
          <li key={label}>
            <label>
              <input type="checkbox" checked={Boolean(st.done?.[i])} onChange={(e) => setSt({ ...st, done: { ...(st.done || {}), [i]: e.target.checked } })} />
              <span>{label}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Tips() {
  return (
    <section className="home-sec home-card" aria-labelledby="home-tips-h" data-testid="home-tips">
      <h2 id="home-tips-h">Keyboard shortcuts</h2>
      <ul className="home-tips">
        <li><Keyboard size={16} aria-hidden="true" /><span><kbd>Ctrl</kbd> + <kbd>K</kbd> opens quick search where the top bar offers it.</span></li>
        <li><Keyboard size={16} aria-hidden="true" /><span><kbd>Tab</kbd> moves between links; the first Tab on any page offers Skip to content.</span></li>
      </ul>
    </section>
  );
}

/* ---- Page --------------------------------------------------------------- */
export default function HomePage() {
  const { me, loading, error } = useMe() || {};
  const can = useCan();
  const role = me?.role;
  const today = useMemo(() => new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" }), []);

  useEffect(() => { document.title = "Home | MPLADS Risk Intelligence"; }, []);

  if (loading || !me) {
    return (
      <div className="home" aria-busy="true" data-testid="home-loading">
        {error ? <p className="home-empty" role="alert">We could not load your profile. Reload the page to try again.</p> : (
          <>
            <Skeleton height={190} />
            <Skeleton height={260} />
            <Skeleton height={260} />
          </>
        )}
      </div>
    );
  }

  const name = firstName(me);
  return (
    <div className="home" data-testid="home-page">
      <section className="home-hero" aria-labelledby="home-h1" data-testid="home-welcome">
        <p className="home-date">{today}</p>
        <h1 id="home-h1">Namaste{name ? `, ${name}` : ""}</h1>
        <p className="home-role">
          <span className="home-chip">{ROLE_LABELS[role] || "No role yet"}</span>
          <span className="home-scope">{scopeText(me)}</span>
        </p>
        <p className="home-lead">
          {ROLE_SCOPE_COPY[role] || "Your account has no role yet, so no project data is shown."} This platform helps spot unusual patterns in MPLADS works so people can look at them sooner.
        </p>
        <p className="home-guard"><ShieldCheck size={18} aria-hidden="true" /><span>It is decision support. A risk signal is a prompt for human verification, not a finding.</span></p>
        <p className="home-synth"><Info size={14} aria-hidden="true" /> Everything here is synthetic demonstration data.</p>
      </section>

      <GuidedDemo />

      <div className="home-cols">
        <div className="home-main">
          <Attention role={role} />
          <Tasks can={can} />
          <Loop role={role} />
        </div>
        <aside className="home-side" aria-label="Your workspace">
          <Checklist role={role} />
          <Recent />
          <Tips />
          <p className="home-help"><Compass size={14} aria-hidden="true" /> <a href="/help">Help and guidance</a></p>
        </aside>
      </div>
    </div>
  );
}
