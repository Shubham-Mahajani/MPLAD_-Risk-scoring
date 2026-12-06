import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Check, PlayCircle, X } from "lucide-react";
import { useFetch } from "../../shared/hooks";
import { useCan, useMe } from "../../app/MeContext";

const KEY = "mplads.home.demo.v1";
const read = () => { try { return JSON.parse(window.localStorage.getItem(KEY) || "{}"); } catch { return {}; } };

/** Role-aware, dismissible walkthrough. Reopen it any time from the Help page via /home?demo=1. */
export default function GuidedDemo() {
  const can = useCan();
  const { me } = useMe() || {};
  const [params, setParams] = useSearchParams();
  const [st, setSt] = useState(read);
  const wantsOpen = params.get("demo") === "1";
  useEffect(() => {
    if (wantsOpen) {
      setSt((s) => ({ ...s, dismissed: false }));
      setParams((p) => { p.delete("demo"); return p; }, { replace: true });
    }
  }, [wantsOpen, setParams]);
  useEffect(() => { try { window.localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* ignore */ } }, [st]);

  const canRisk = can("risk.view"), canProj = can("project.view");
  const plain = !canRisk && canProj && me?.role !== "PLATFORM_ADMIN";
  const top = useFetch("/risk-queue", { page_size: 1 }, { enabled: canRisk });
  const first = useFetch("/projects", { page_size: 1 }, { enabled: plain });

  const hero = top.data?.[0];
  const heroId = hero?.project_id || hero?.project?.id;
  const heroCode = hero?.project?.source_project_id || "the top-ranked project";
  const heroScore = hero?.overall_risk_score != null ? ` (score ${Number(hero.overall_risk_score).toFixed(1)})` : "";
  const anyId = first.data?.[0]?.id;
  const role = me?.role;

  const steps = useMemo(() => {
    const projLink = (tab) => (heroId ? `/projects/${heroId}${tab ? `?tab=${tab}` : ""}` : "/projects");
    if (canRisk) return [
      { id: "upload", perm: "ingestion.upload", title: "Upload a workbook", body: "Preview the file, see row-level errors and what would change, then confirm.", to: "/ingestion", cta: "Open upload" },
      { id: "queue", perm: "risk.view", title: "Open the risk queue", body: "Projects sorted by review priority, with coverage shown so missing data is never read as low risk.", to: "/risk-queue", cta: "Open queue" },
      { id: "why", perm: "risk.view", title: `Inspect ${heroCode}: why it ranks here`, body: `${heroScore ? `Top of the queue${heroScore}. ` : ""}Open the Risk tab for the score breakdown and the comparison with peers.`, to: projLink("risk"), cta: "Open Risk tab" },
      { id: "map", perm: "dashboard.view", title: "See the district map", body: "Schematic tiles by review priority, with a table fallback.", to: "/map", cta: "Open map" },
      { id: "brief", perm: "risk.view", title: "Print the case brief", body: "On the Risk tab choose Print case brief for a one-page summary to sign and file.", to: projLink("risk"), cta: "Open case to print" },
    ];
    if (role === "PLATFORM_ADMIN") return [
      { id: "users", perm: "users.manage", title: "Review who has access", body: "Give new sign-ins a role and scope, or turn access off.", to: "/admin/users", cta: "Open users" },
      { id: "audit", perm: "audit.view", title: "Check the audit trail", body: "Every change is recorded in a tamper-evident chain.", to: "/audit", cta: "Open audit trail" },
    ];
    const ia = role === "IMPLEMENTING_AGENCY";
    return [
      { id: "projects", perm: "project.view", title: ia ? "See your assigned works" : "See the works in your scope", body: "Filter by status or district and open any record.", to: "/projects", cta: "Open projects" },
      { id: "one", perm: "project.view", title: "Open one work", body: ia ? "Check its status, then use the Progress tab to report progress." : "Check its status, payments and documents you are allowed to see.", to: anyId ? `/projects/${anyId}` : "/projects", cta: "Open a work" },
      { id: "map", perm: "dashboard.view", title: "See the district map", body: "Where works are concentrated across your scope.", to: "/map", cta: "Open map" },
      { id: "audit", perm: "audit.view", title: "Check the audit trail", body: "See what was recorded about your actions.", to: "/audit", cta: "Open audit trail" },
    ];
  }, [canRisk, heroId, heroCode, heroScore, anyId, role]);

  const mine = steps.filter((s) => can(s.perm));
  if (!mine.length) return null;
  const visited = st.visited || {};
  const done = mine.filter((s) => visited[s.id]).length;
  const mark = (id) => setSt((s) => ({ ...s, visited: { ...(s.visited || {}), [id]: true } }));

  if (st.dismissed) {
    return (
      <p className="gd-closed" data-testid="guided-demo-closed">
        <PlayCircle size={16} aria-hidden="true" /> Guided demo hidden.{" "}
        <button type="button" className="home-linkbtn" onClick={() => setSt({ ...st, dismissed: false })} data-testid="guided-demo-show">Show the guided demo</button>
      </p>
    );
  }
  return (
    <section className="home-card gd" aria-labelledby="gd-h" data-testid="guided-demo">
      <div className="home-card-head">
        <div>
          <p className="kicker">Guided demo</p>
          <h2 id="gd-h">{mine.length} steps to see the whole story</h2>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSt({ ...st, dismissed: true })} aria-label="Dismiss guided demo" data-testid="guided-demo-dismiss"><X size={14} aria-hidden="true" /> Dismiss</button>
      </div>
      <p className="home-sub" aria-live="polite">{done} of {mine.length} visited. Steps your role cannot do are left out. All data is synthetic.</p>
      <ol className="gd-steps">
        {mine.map((s, i) => (
          <li key={s.id} className={`gd-step${visited[s.id] ? " is-done" : ""}`} data-testid={`guided-demo-step-${s.id}`}>
            <span className="gd-num" aria-hidden="true">{visited[s.id] ? <Check size={14} /> : i + 1}</span>
            <div className="gd-body">
              <strong>{s.title}</strong>
              <span>{s.body}</span>
            </div>
            <Link className="btn btn-sm gd-go" to={s.to} onClick={() => mark(s.id)}>{s.cta}<ArrowRight size={14} aria-hidden="true" /></Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
