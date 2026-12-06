import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowRight, ArrowUp, Check, Minus, Printer } from "lucide-react";
import { useLang } from "../../app/lang";
import { Badge, Card, RiskBadge } from "../../shared/ui";
import { getContent } from "./content";
import Calculator from "./Calculator";
import "./help.css";

/* ---- small structural pieces (no copy in here) ---- */

function Section({ id, title, lead, children }) {
  return (
    <section className="hc-section" id={id} aria-labelledby={`${id}-h`} data-testid={`help-${id}`}>
      <h2 id={`${id}-h`} tabIndex={-1}>{title}</h2>
      {lead && <p className="hc-lead">{lead}</p>}
      {children}
    </section>
  );
}

const List = ({ items }) => <ul className="hc-list">{items.map((t) => <li key={t}>{t}</li>)}</ul>;

function Flow({ steps, alt, lanes, label }) {
  return (
    <figure className="hc-flow-fig">
      <figcaption className="sr-only">{alt}</figcaption>
      <ol className="hc-flow" aria-label={label}>
        {steps.map((s, i) => (
          <li key={s.id || s.label} className={`hc-step${s.who ? ` is-${s.who}` : ""}`}>
            <span className="hc-step-n" aria-hidden="true">{i + 1}</span>
            <strong>{s.label}</strong>
            <span>{s.text}</span>
            {s.who && <span className="hc-step-who">{lanes[s.who]}</span>}
          </li>
        ))}
      </ol>
    </figure>
  );
}

function Detector({ d, ui }) {
  return (
    <article className="hc-det" id={`det-${d.id}`}>
      <header>
        <h4>{d.name}</h4>
        <Badge tone="accent">{d.weight}%</Badge>
      </header>
      <p>{d.what}</p>
      <pre className="hc-formula" aria-label={ui.formulaLabel} tabIndex={0}>{d.formula}</pre>
      <List items={d.points} />
      <p className="hc-limit">{d.limits}</p>
    </article>
  );
}

function RolesTable({ c }) {
  const r = c.roles;
  return (
    <div className="table-wrap hc-matrix">
      <table className="table compact">
        <caption>{r.tableCaption}</caption>
        <thead>
          <tr>
            <th scope="col">{r.capabilityHead}</th>
            {r.roleCols.map((x) => <th scope="col" key={x.id} className="hc-c">{x.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {r.matrix.map(([label, allowed]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              {r.roleCols.map((x) => {
                const ok = allowed.includes(x.id);
                return (
                  <td key={x.id} className="hc-c">
                    {ok ? <Check size={16} aria-hidden="true" className="hc-yes" /> : <Minus size={16} aria-hidden="true" className="hc-no" />}
                    <span className="sr-only">{ok ? c.ui.yes : c.ui.no}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Glossary({ c }) {
  const [q, setQ] = useState("");
  const items = c.glossary;
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? items.filter(([t, d]) => `${t} ${d}`.toLowerCase().includes(s)) : items;
  }, [q, items]);
  return (
    <>
      <div className="hc-gfilter">
        <label htmlFor="hc-gq" className="field-label">{c.ui.glossaryFilter}</label>
        <input id="hc-gq" type="search" className="input" value={q} onChange={(e) => setQ(e.target.value)}
          placeholder={c.ui.glossaryPlaceholder} autoComplete="off" data-testid="help-glossary-filter" />
        <p className="hint" role="status">{c.ui.glossaryCount(shown.length, items.length)}</p>
      </div>
      {shown.length === 0 ? <p className="notice">{c.ui.glossaryEmpty}</p> : (
        <dl className="hc-gloss">
          {shown.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}
        </dl>
      )}
    </>
  );
}

/* ---- page ---- */

export default function HelpPage() {
  const { lang } = useLang();
  const c = useMemo(() => getContent(lang), [lang]);
  const { hash } = useLocation();
  const [active, setActive] = useState(c.sections[0].id);
  const [tocOpen, setTocOpen] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 1025px)").matches);

  // desktop: contents always open; mobile: collapsible
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1025px)");
    const on = () => setTocOpen(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  // print: expand every FAQ answer, then restore
  useEffect(() => {
    let closed = [];
    const before = () => { closed = [...document.querySelectorAll(".hc-faq details:not([open])")]; closed.forEach((d) => { d.open = true; }); };
    const after = () => { closed.forEach((d) => { d.open = false; }); closed = []; };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => { window.removeEventListener("beforeprint", before); window.removeEventListener("afterprint", after); };
  }, []);

  const goTo = (id) => {
    window.history.replaceState(null, "", `#${id}`);
    const el = document.getElementById(id);
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    el.classList.add("is-target");
    setTimeout(() => el.classList.remove("is-target"), 2800);
    const h = el.querySelector("h2");
    if (h) h.focus({ preventScroll: true });
  };

  // deep link: scroll to and highlight the target section (SPA navigation does not do this itself)
  useEffect(() => {
    const id = decodeURIComponent((hash || "").replace(/^#/, ""));
    if (!id) return undefined;
    const el = document.getElementById(id);
    if (!el) return undefined;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    el.classList.add("is-target");
    const h = el.querySelector("h2");
    if (h) h.focus({ preventScroll: true });
    const t = setTimeout(() => el.classList.remove("is-target"), 2800);
    return () => { clearTimeout(t); el.classList.remove("is-target"); };
  }, [hash]);

  // scroll-spy for the contents list
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return undefined;
    const els = c.sections.map((s) => document.getElementById(s.id)).filter(Boolean);
    const io = new IntersectionObserver((entries) => {
      const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (vis[0]) setActive(vis[0].target.id);
    }, { rootMargin: "-120px 0px -65% 0px" });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [c]);

  const S = Object.fromEntries(c.sections.map((s) => [s.id, s.title]));
  const st = c.start, sc = c.scoring, ra = c.rai, ro = c.roles, da = c.data, sk = c.shortcuts, ac = c.accessibility;

  return (
    <div className="page hc" data-testid="help-page" lang={lang}>
      <header className="hc-hero">
        <p className="kicker">{c.ui.pageKicker}</p>
        <h1>{c.ui.pageTitle}</h1>
        <p className="hc-lead">{c.ui.pageLead}</p>
        <div className="hc-hero-meta">
          <span className="hint">{c.ui.updated}</span>
          {c.pending && <Badge tone="warn">{c.ui.pending}</Badge>}
          <button type="button" className="btn btn-ghost btn-sm hc-print" onClick={() => window.print()} data-testid="help-print">
            <Printer size={15} aria-hidden="true" /> {c.ui.print}
          </button>
        </div>
      </header>

      <div className="hc-layout">
        <nav className="hc-toc" aria-label={c.ui.toc} data-testid="help-toc">
          <details open={tocOpen} onToggle={(e) => { if (window.matchMedia("(max-width: 1024px)").matches) setTocOpen(e.currentTarget.open); }}>
            <summary>{c.ui.tocToggle}</summary>
            <p className="hc-toc-title" aria-hidden="true">{c.ui.toc}</p>
            <ol>
              {c.sections.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} aria-current={active === s.id ? "location" : undefined}
                    onClick={(e) => { e.preventDefault(); goTo(s.id); if (window.matchMedia("(max-width: 1024px)").matches) setTocOpen(false); }}>
                    {s.title}
                  </a>
                </li>
              ))}
            </ol>
          </details>
        </nav>

        <div className="hc-main">
          {/* START */}
          <Section id="start" title={S.start} lead={st.lead}>
            <div className="hc-two">
              <Card title={st.isTitle}><List items={st.is} /></Card>
              <Card title={st.isNotTitle}><List items={st.isNot} /></Card>
            </div>
            <h3>{st.loopTitle}</h3>
            <p>{st.loopIntro}</p>
            <Flow steps={st.loop} alt={st.loopAlt} lanes={{ auto: st.laneAuto, human: st.laneHuman }} label={st.loopTitle} />
            <h3>{st.nextTitle}</h3>
            <ul className="hc-links">
              {st.next.map((n) => (
                <li key={n.label}>
                  {n.to ? <Link to={n.to}>{n.label} <ArrowRight size={14} aria-hidden="true" /></Link>
                    : <a href={n.href}>{n.label} <ArrowRight size={14} aria-hidden="true" /></a>}
                </li>
              ))}
            </ul>
          </Section>

          {/* SCORING */}
          <Section id="scoring" title={S.scoring} lead={sc.lead}>
            <h3>{sc.detectorsTitle}</h3>
            <p>{sc.detectorsIntro}</p>
            <div className="hc-dets">{sc.detectors.map((d) => <Detector key={d.id} d={d} ui={c.ui} />)}</div>

            <h3>{sc.weightsTitle}</h3>
            <p>{sc.weightsIntro}</p>
            <pre className="hc-formula" aria-label={c.ui.formulaLabel} tabIndex={0}>{sc.composite}</pre>

            <h3>{sc.scoreVsCoverageTitle}</h3>
            <dl className="hc-defs">
              {sc.scoreVsCoverage.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}
            </dl>
            <p>{sc.minCoverage}</p>

            <h3>{sc.bandsTitle}</h3>
            <div className="table-wrap">
              <table className="table compact">
                <caption>{sc.bandsTitle}</caption>
                <thead><tr>{sc.bandCols.map((x) => <th scope="col" key={x}>{x}</th>)}</tr></thead>
                <tbody>
                  {sc.bands.map((b) => (
                    <tr key={b.band}>
                      <th scope="row"><RiskBadge band={b.band} /></th>
                      <td className="num">{b.range}</td>
                      <td>{b.text}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="hint">{sc.bandsNote}</p>

            <div className="notice warn hc-callout">
              <strong>{sc.unavailableTitle}.</strong> {sc.unavailable}
            </div>

            <Calculator t={sc.calc} detectors={sc.detectors} bands={sc.bands} />
          </Section>

          {/* RESPONSIBLE AI */}
          <Section id="responsible-ai" title={S["responsible-ai"]} lead={ra.lead}>
            <h3>{ra.loopTitle}</h3>
            <figure className="hc-flow-fig">
              <figcaption className="sr-only">{ra.loopAlt}</figcaption>
              <ol className="hc-flow hc-flow-4" aria-label={ra.loopTitle}>
                {ra.flow.map((s, i) => (
                  <li key={s.label} className={`hc-step${i === 2 ? " is-human" : ""}`}>
                    <span className="hc-step-n" aria-hidden="true">{i + 1}</span>
                    <strong>{s.label}</strong><span>{s.text}</span>
                  </li>
                ))}
              </ol>
              <p className="hc-side">{ra.assistantNote}</p>
            </figure>
            <div className="hc-two">
              <Card title={ra.doesTitle}><List items={ra.does} /></Card>
              <Card title={ra.doesNotTitle}><List items={ra.doesNot} /></Card>
            </div>
            <h3>{ra.assistantTitle}</h3>
            <List items={ra.assistant} />
            <h3>{ra.limitsTitle}</h3>
            <List items={ra.limits} />
            <h3>{ra.vocabTitle}</h3>
            <dl className="hc-defs">{ra.vocab.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>
            <p className="hint">{ra.vocabNote}</p>
          </Section>

          {/* ROLES */}
          <Section id="roles" title={S.roles} lead={ro.lead}>
            <div className="notice hc-callout">{ro.enforce}</div>
            <div className="hc-roles">
              {ro.roleCols.map((r) => (
                <Card key={r.id} title={r.label}><p>{ro.summaries[r.id]}</p></Card>
              ))}
            </div>
            <RolesTable c={c} />
            <List items={ro.notes} />
            <h3>{ro.scopeTitle}</h3>
            <List items={ro.scope} />
          </Section>

          {/* DATA */}
          <Section id="data" title={S.data} lead={da.lead}>
            <dl className="hc-defs hc-defs-wide">{da.items.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>
          </Section>

          {/* SHORTCUTS */}
          <Section id="shortcuts" title={S.shortcuts} lead={sk.lead}>
            <div className="table-wrap">
              <table className="table compact">
                <caption>{sk.tableCaption}</caption>
                <thead><tr><th scope="col">{sk.keyHead}</th><th scope="col">{sk.doHead}</th></tr></thead>
                <tbody>
                  {sk.rows.map(([keys, text]) => (
                    <tr key={keys.join("+") + text}>
                      <th scope="row" className="hc-keys">{keys.map((k, i) => <span key={k}>{i > 0 && <span aria-hidden="true"> + </span>}<kbd>{k}</kbd></span>)}</th>
                      <td>{text}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="hint">{sk.mac}</p>
            <h3>{sk.newTitle}</h3>
            <List items={sk.news} />
          </Section>

          {/* ACCESSIBILITY */}
          <Section id="accessibility" title={S.accessibility} lead={ac.lead}>
            <List items={ac.features} />
            <h3>{ac.limitsTitle}</h3>
            <List items={ac.limits} />
            <p>{ac.reader}</p>
            <p>{ac.keyboard}</p>
            <p>{ac.print}</p>
            <h3>{ac.feedbackTitle}</h3>
            <p>{ac.feedback}</p>
            <p className="notice warn">{ac.contact}</p>
          </Section>

          {/* GLOSSARY */}
          <Section id="glossary" title={S.glossary}>
            <Glossary c={c} />
          </Section>

          {/* FAQ */}
          <Section id="faq" title={S.faq}>
            <div className="hc-faq">
              {c.faq.map(([q, a]) => (
                <details key={q}>
                  <summary>{q}</summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </Section>

          <p className="hc-top">
            <a href="#start" onClick={(e) => { e.preventDefault(); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
              <ArrowUp size={14} aria-hidden="true" /> {c.ui.top}
            </a>
          </p>
        </div>
      </div>
    </div>
  );
}
