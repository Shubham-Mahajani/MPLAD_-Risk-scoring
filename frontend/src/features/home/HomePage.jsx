import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CheckCircle2, Clock, Compass, Info, Keyboard, RefreshCw, ShieldCheck, X } from "lucide-react";
import { useFetch } from "../../shared/hooks";
import { useCan, useMe } from "../../app/MeContext";
import { useLang } from "../../app/lang";
import { useTx } from "../../shared/tx";
import { labelRole } from "../../shared/constants";
import { Skeleton } from "../../shared/ui";
import { getHomeConfig } from "./homeConfig";
import GuidedDemo from "./GuidedDemo";
import { clearRecent, getRecent, rememberProject } from "./recent";
import "./home.css";

const firstName = (me) => {
  const raw = String(me?.display_name || me?.email || "").split("(")[0].trim();
  const base = raw.includes("@") ? raw.split("@")[0].replace(/[._-]+/g, " ") : raw;
  const word = base.split(/\s+/)[0] || "";
  return word ? word.charAt(0).toUpperCase() + word.slice(1) : "";
};

function scopeText(me, t) {
  const role = me?.role;
  if (role === "IMPLEMENTING_AGENCY") return me?.agency?.name ? t("homeScopeAgencyNamed", { name: me.agency.name }) : t("homeScopeAgencyDefault");
  if (role === "PLATFORM_ADMIN") return t("homeScopeAdmin");
  const names = (me?.jurisdictions || []).map((j) => j.name).filter(Boolean);
  if (!names.length) return t("homeScopeNone");
  const prefix = role === "MP_OFFICE" ? t("homeScopeConstituency") : names.length > 1 ? t("homeScopeDistricts") : t("homeScopeDistrict");
  return `${prefix}: ${names.join(", ")}`;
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
  const { t } = useLang();
  const tx = useTx();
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
  else if (failed) body = <span>{t("homeAttentionUnavailable")}</span>;
  else if (isConfig) body = <span>{t("homeAttentionActiveConfig")} <strong className="home-num">{String(value)}</strong></span>;
  else body = <span><strong className="home-num">{value}</strong> {item.tx ? tx(...item.tx.text(value)) : item.text(value)}</span>;

  return (
    <li className={`home-att tone-${tone}`} data-testid={`home-attention-${item.key}`}>
      <span className="home-att-icon" aria-hidden="true">{zero ? <CheckCircle2 size={20} /> : <Icon size={20} />}</span>
      <div className="home-att-text">{body}</div>
      {failed ? (
        <button type="button" className="btn btn-ghost btn-sm btn-equal" onClick={res.reload}><RefreshCw size={14} aria-hidden="true" /> {t("commonRetry")}</button>
      ) : value !== undefined && !zero ? (
        <Link className="btn btn-sm btn-equal home-att-link" to={item.link}>{item.tx ? tx(...item.tx.cta) : item.cta}<ArrowRight size={14} aria-hidden="true" /></Link>
      ) : null}
    </li>
  );
}

function Attention({ role, attentionMap }) {
  const { t } = useLang();
  const items = attentionMap[role];
  return (
    <section className="home-sec home-card" aria-labelledby="home-attention-h" data-testid="home-attention">
      <h2 id="home-attention-h">{t("homeAttentionHeading")}</h2>
      <p className="home-sub">{t("homeAttentionSub")}</p>
      {items ? <ul className="home-att-list">{items.map((it) => <AttentionItem key={it.key} item={it} />)}</ul>
        : <p className="home-empty">{t("homeAttentionEmpty")}</p>}
    </section>
  );
}

/* ---- Tasks -------------------------------------------------------------- */
function Tasks({ can, taskList }) {
  const { t } = useLang();
  const tx = useTx();
  const tasks = taskList.filter((item) => item.perm.every((p) => can(p)));
  return (
    <section className="home-sec home-card" aria-labelledby="home-tasks-h" data-testid="home-tasks">
      <h2 id="home-tasks-h">{t("homeTasksHeading")}</h2>
      <p className="home-sub">{t("homeTasksSub")}</p>
      {tasks.length === 0 ? <p className="home-empty">{t("homeTasksEmpty")}</p> : (
        <ul className="home-tasks fit-grid">
          {tasks.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.id}>
                <Link to={item.to} className="home-task" data-testid={`home-task-${item.id}`}>
                  <span className="home-task-icon" aria-hidden="true"><Icon size={22} /></span>
                  <span className="home-task-body">
                    <span className="home-task-title">{item.tx ? tx(...item.tx.title) : item.title}</span>
                    <span className="home-task-does">{item.tx ? tx(...item.tx.does) : item.does}</span>
                    <span className="home-task-steps"><Clock size={12} aria-hidden="true" /> {item.tx ? tx(...item.tx.steps) : item.steps}</span>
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
function Loop({ role, loopSteps, roleSteps }) {
  const { t } = useLang();
  const cfg = roleSteps[role];
  const mine = new Set(cfg?.steps || []);
  return (
    <section className="home-sec home-card" aria-labelledby="home-loop-h" data-testid="home-loop">
      <h2 id="home-loop-h">{t("homeLoopHeading")}</h2>
      <ol className="home-loop fit-row">
        {loopSteps.map((s, i) => (
          <li key={i} className={mine.has(i) ? "mine" : ""} aria-current={mine.has(i) ? "step" : undefined}>
            <span className="home-loop-dot" aria-hidden="true">{i + 1}</span>
            <span className="home-loop-label">{s.label}{mine.has(i) && <span className="home-you"> {t("homeYourStep")}</span>}</span>
            <span className="home-loop-desc">{s.desc}</span>
          </li>
        ))}
      </ol>
      <div className="home-loop-foot">
        {cfg && <p className="home-sub">{cfg.note}</p>}
        <p className="home-sub"><Link to="/help#scoring">{t("homeHowScoresWork")}</Link></p>
      </div>
    </section>
  );
}

/* ---- Recent + checklist + tips ------------------------------------------ */
function Recent() {
  const { t } = useLang();
  const [rows, setRows] = useState(() => getRecent());
  return (
    <section className="home-sec home-card" aria-labelledby="home-recent-h" data-testid="home-recent">
      <div className="home-card-head">
        <h2 id="home-recent-h">{t("homeRecentHeading")}</h2>
        {rows.length > 0 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => { clearRecent(); setRows([]); }}>{t("commonClear")}</button>}
      </div>
      {rows.length === 0 ? <p className="home-empty">{t("homeRecentEmpty")}</p> : (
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

function Checklist({ role, checklists }) {
  const { t } = useLang();
  const items = checklists[role] || [];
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
        <h2 id="home-check-h">{t("homeChecklistHeading")}</h2>
        <p className="home-empty">{t("homeChecklistHidden")} <button type="button" className="home-linkbtn" onClick={() => { setSt({ ...st, dismissed: false }); requestAnimationFrame(() => document.querySelector('[data-testid="home-checklist"] .btn-sm')?.focus()); }}>{t("homeShowChecklistAgain")}</button></p>
      </section>
    );
  }
  return (
    <section className="home-sec home-card" aria-labelledby="home-check-h" data-testid="home-checklist">
      <div className="home-card-head">
        <h2 id="home-check-h">{t("homeChecklistHeading")}</h2>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setSt({ ...st, dismissed: true }); requestAnimationFrame(() => document.querySelector('[data-testid="home-checklist"] .home-linkbtn')?.focus()); }} aria-label={t("homeChecklistDismissAria")}><X size={14} aria-hidden="true" /> {t("commonDismiss")}</button>
      </div>
      <p className="home-sub" aria-live="polite">{t("homeChecklistProgress", { done, total: items.length })}</p>
      <ul className="home-check">
        {items.map((label, i) => (
          <li key={i}>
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
  const { t } = useLang();
  return (
    <section className="home-sec home-card" aria-labelledby="home-tips-h" data-testid="home-tips">
      <h2 id="home-tips-h">{t("homeTipsHeading")}</h2>
      <ul className="home-tips">
        <li><Keyboard size={16} aria-hidden="true" /><span><kbd>Ctrl</kbd> + <kbd>K</kbd> {t("homeTipCtrlK")}</span></li>
        <li><Keyboard size={16} aria-hidden="true" /><span><kbd>Tab</kbd> {t("homeTipTab")}</span></li>
      </ul>
    </section>
  );
}

/* ---- Page --------------------------------------------------------------- */
export default function HomePage() {
  const { me, loading, error } = useMe() || {};
  const can = useCan();
  const { lang, t } = useLang();
  const cfg = useMemo(() => getHomeConfig(lang), [lang]);
  const role = me?.role;
  const today = useMemo(() => new Date().toLocaleDateString(lang === "hi" ? "hi-IN" : "en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" }), [lang]);

  useEffect(() => { document.title = t("homeDocTitle"); }, [t]);

  if (loading || !me) {
    return (
      <div className="home" aria-busy="true" data-testid="home-loading">
        {error ? <p className="home-empty" role="alert">{t("homeLoadingError")}</p> : (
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
        <h1 id="home-h1">{t("homeNamaste")}{name ? `, ${name}` : ""}</h1>
        <p className="home-role">
          <span className="home-chip">{labelRole(role, lang)}</span>
          <span className="home-scope">{scopeText(me, t)}</span>
        </p>
        <p className="home-lead">
          {cfg.roleScopeCopy[role] || t("homeLeadFallback")} {t("homeLeadSuffix")}
        </p>
        <p className="home-guard"><ShieldCheck size={18} aria-hidden="true" /><span>{t("homeGuard")}</span></p>
        <p className="home-synth"><Info size={14} aria-hidden="true" /> {t("homeSynth")}</p>
      </section>

      <GuidedDemo />

      <div className="home-cols">
        <div className="home-main">
          <Attention role={role} attentionMap={cfg.attention} />
          <Tips />
        </div>
        <aside className="home-side" aria-label={t("homeYourWorkspace")}>
          <Checklist role={role} checklists={cfg.checklists} />
          <Recent />
          <p className="home-help"><Compass size={14} aria-hidden="true" /> <Link to="/help">{t("homeHelpLink")}</Link></p>
        </aside>
      </div>

      <Tasks can={can} taskList={cfg.tasks} />

      <Loop role={role} loopSteps={cfg.loop} roleSteps={cfg.roleSteps} />
    </div>
  );
}
