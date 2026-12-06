import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Check, PlayCircle, X } from "lucide-react";
import { useFetch } from "../../shared/hooks";
import { useCan, useMe } from "../../app/MeContext";
import { useLang } from "../../app/lang";

const KEY = "mplads.home.demo.v1";
const read = () => { try { return JSON.parse(window.localStorage.getItem(KEY) || "{}"); } catch { return {}; } };

/** Role-aware, dismissible walkthrough. Reopen it any time from the Help page via /home?demo=1. */
export default function GuidedDemo() {
  const can = useCan();
  const { me } = useMe() || {};
  const { t } = useLang();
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
  const heroCode = hero?.project?.source_project_id || t("gdTopRankedFallback");
  const heroScore = hero?.overall_risk_score != null ? t("gdScoreNote", { score: Number(hero.overall_risk_score).toFixed(1) }) : "";
  const anyId = first.data?.[0]?.id;
  const role = me?.role;

  const steps = useMemo(() => {
    const projLink = (tab) => (heroId ? `/projects/${heroId}${tab ? `?tab=${tab}` : ""}` : "/projects");
    if (canRisk) {
      const topNote = heroScore ? t("gdTopOfQueue", { scoreNote: heroScore }) : "";
      return [
        { id: "upload", perm: "ingestion.upload", title: t("gdStepUploadTitle"), body: t("gdStepUploadBody"), to: "/ingestion", cta: t("gdStepUploadCta") },
        { id: "queue", perm: "risk.view", title: t("gdStepQueueTitle"), body: t("gdStepQueueBody"), to: "/risk-queue", cta: t("gdStepQueueCta") },
        { id: "why", perm: "risk.view", title: t("gdStepWhyTitle", { code: heroCode }), body: t("gdStepWhyBody", { topNote }), to: projLink("risk"), cta: t("gdStepWhyCta") },
        { id: "map", perm: "dashboard.view", title: t("gdStepMapTitle"), body: t("gdStepMapBody"), to: "/map", cta: t("gdStepMapCta") },
        { id: "brief", perm: "risk.view", title: t("gdStepBriefTitle"), body: t("gdStepBriefBody"), to: projLink("risk"), cta: t("gdStepBriefCta") },
      ];
    }
    if (role === "PLATFORM_ADMIN") return [
      { id: "users", perm: "users.manage", title: t("gdStepUsersTitle"), body: t("gdStepUsersBody"), to: "/admin/users", cta: t("gdStepUsersCta") },
      { id: "audit", perm: "audit.view", title: t("gdStepAuditTitle"), body: t("gdStepAuditBody"), to: "/audit", cta: t("gdStepAuditCta") },
    ];
    const ia = role === "IMPLEMENTING_AGENCY";
    return [
      { id: "projects", perm: "project.view", title: ia ? t("gdStepProjIaTitle") : t("gdStepProjOtherTitle"), body: t("gdStepProjBody"), to: "/projects", cta: t("gdStepProjCta") },
      { id: "one", perm: "project.view", title: t("gdStepOneTitle"), body: ia ? t("gdStepOneIaBody") : t("gdStepOneOtherBody"), to: anyId ? `/projects/${anyId}` : "/projects", cta: t("gdStepOneCta") },
      { id: "map", perm: "dashboard.view", title: t("gdStepMapTitle"), body: t("gdStepMapOtherBody"), to: "/map", cta: t("gdStepMapCta") },
      { id: "audit", perm: "audit.view", title: t("gdStepAuditTitle"), body: t("gdStepAuditSelfBody"), to: "/audit", cta: t("gdStepAuditCta") },
    ];
  }, [canRisk, heroId, heroCode, heroScore, anyId, role, t]);

  const mine = steps.filter((s) => can(s.perm));
  if (!mine.length) return null;
  const visited = st.visited || {};
  const done = mine.filter((s) => visited[s.id]).length;
  const mark = (id) => setSt((s) => ({ ...s, visited: { ...(s.visited || {}), [id]: true } }));

  if (st.dismissed) {
    return (
      <p className="gd-closed" data-testid="guided-demo-closed">
        <PlayCircle size={16} aria-hidden="true" /> {t("gdHiddenMsg")}{" "}
        <button type="button" className="home-linkbtn" onClick={() => { setSt({ ...st, dismissed: false }); requestAnimationFrame(() => document.querySelector('[data-testid="guided-demo-dismiss"]')?.focus()); }} data-testid="guided-demo-show">{t("gdShowBtn")}</button>
      </p>
    );
  }
  return (
    <section className="home-card gd" aria-labelledby="gd-h" data-testid="guided-demo">
      <div className="home-card-head">
        <div>
          <p className="kicker">{t("gdKicker")}</p>
          <h2 id="gd-h">{t("gdHeading", { n: mine.length })}</h2>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setSt({ ...st, dismissed: true }); requestAnimationFrame(() => document.querySelector('[data-testid="guided-demo-show"]')?.focus()); }} aria-label={t("gdDismissAria")} data-testid="guided-demo-dismiss"><X size={14} aria-hidden="true" /> {t("commonDismiss")}</button>
      </div>
      <p className="home-sub" aria-live="polite">{t("gdSub", { done, total: mine.length })}</p>
      <ol className="gd-steps">
        {mine.map((s, i) => (
          <li key={s.id} className={`gd-step${visited[s.id] ? " is-done" : ""}`} data-testid={`guided-demo-step-${s.id}`}>
            <span className="gd-num" aria-hidden="true">{visited[s.id] ? <Check size={14} /> : i + 1}</span>
            <div className="gd-body">
              <strong>{s.title}</strong>
              <span>{s.body}</span>
            </div>
            <Link className="btn btn-sm btn-equal gd-go" to={s.to} onClick={() => mark(s.id)}>{s.cta}<ArrowRight size={14} aria-hidden="true" /></Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
