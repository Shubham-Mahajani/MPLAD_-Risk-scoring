import { Suspense, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { UserButton } from "@clerk/react";
import { FileCheck2, FileSpreadsheet, FolderKanban, LayoutDashboard, ListOrdered, Menu, ScrollText, SearchCheck, ShieldAlert,
  Users, X } from "lucide-react";
import { ROLE_LABELS, useCan, useMe } from "./MeContext";
import { AppFooter, BrandMark, Breadcrumbs, Spinner } from "../shared/ui";

export function SyntheticBanner() {
  return (
    <div className="top-stack">
      <div className="ribbon" aria-hidden="true" />
      <div className="synthetic-banner" data-testid="synthetic-data-banner" role="note">
        <ShieldAlert size={14} aria-hidden="true" />
        <span>Synthetic data — not connected to government systems. Risk signals require human verification.</span>
      </div>
    </div>
  );
}

function NavItem({ to, icon: Icon, label, testId }) {
  return (
    <NavLink to={to} className={({ isActive }) => `nav-item${isActive ? " active" : ""}`} data-testid={testId}>
      <Icon size={17} strokeWidth={1.75} aria-hidden="true" /> <span>{label}</span>
    </NavLink>
  );
}

const SECTION_LABELS = {
  dashboard: "Dashboard",
  projects: "Project register",
  "risk-queue": "Risk review queue",
  investigations: "Investigations",
  evidence: "Evidence",
  ingestion: "Data ingestion",
  audit: "Audit trail",
  admin: "Administration",
  users: "Users & access",
};

function useCrumbs() {
  const { pathname } = useLocation();
  const parts = pathname.split("/").filter(Boolean);
  const items = [{ label: "Workspace", to: "/" }];
  let acc = "";
  parts.forEach((p, i) => {
    acc += `/${p}`;
    const known = SECTION_LABELS[p];
    const label = known || (p.length > 14 ? `${p.slice(0, 8)}…` : p);
    // "admin" has no page of its own; link only real destinations
    items.push({ label, to: p === "admin" && i === 0 ? undefined : acc });
  });
  return items;
}

export default function Layout() {
  const { me } = useMe();
  const can = useCan();
  const crumbs = useCrumbs();
  const { pathname } = useLocation();
  const [navOpen, setNavOpen] = useState(false);

  useEffect(() => { setNavOpen(false); }, [pathname]);
  useEffect(() => {
    if (!navOpen) return undefined;
    const onKey = (e) => { if (e.key === "Escape") setNavOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [navOpen]);

  const groups = [
    { label: "Overview", items: [
      can("dashboard.view") && { to: "/dashboard", icon: LayoutDashboard, label: "Dashboard", testId: "nav-dashboard" },
    ] },
    { label: "Work", items: [
      can("project.view") && { to: "/projects", icon: FolderKanban, label: "Project register", testId: "nav-projects" },
      can("ingestion.upload") && { to: "/ingestion", icon: FileSpreadsheet, label: "Data ingestion", testId: "nav-ingestion" },
    ] },
    { label: "Intelligence", items: [
      (can("risk.view") || can("risk.run")) && { to: "/risk-queue", icon: ListOrdered, label: "Risk review queue", testId: "nav-risk-queue" },
      can("investigation.view") && { to: "/investigations", icon: SearchCheck, label: "Investigations", testId: "nav-investigations" },
      can("evidence.view") && { to: "/evidence", icon: FileCheck2, label: "Evidence", testId: "nav-evidence" },
    ] },
    { label: "Administration", items: [
      can("audit.view") && { to: "/audit", icon: ScrollText, label: "Audit trail", testId: "nav-audit" },
      can("users.manage") && { to: "/admin/users", icon: Users, label: "Users & access", testId: "nav-admin-users" },
    ] },
  ].map((g) => ({ ...g, items: g.items.filter(Boolean) })).filter((g) => g.items.length > 0);

  return (
    <div className={`shell${navOpen ? " nav-open" : ""}`}>
      <SyntheticBanner />
      <div className="shell-body">
        <aside className="sidebar" data-testid="sidebar" id="app-sidebar" aria-label="Primary">
          <button type="button" className="icon-btn sm sidebar-close" aria-label="Close navigation" onClick={() => setNavOpen(false)}>
            <X size={14} aria-hidden="true" />
          </button>
          <div className="brand">
            <BrandMark size={40} />
            <div>
              <div className="brand-name">MPLADS Risk Intelligence</div>
              <div className="brand-sub">Audit-triage workspace</div>
            </div>
          </div>
          <nav className="nav" aria-label="Main">
            {groups.map((g) => (
              <div className="nav-group" key={g.label} role="group" aria-label={g.label}>
                <div className="nav-group-label">{g.label}</div>
                {g.items.map((it) => <NavItem key={it.to} {...it} />)}
              </div>
            ))}
          </nav>
          <div className="sidebar-foot">
            <strong>Decision support only</strong>
            A risk signal is a prompt for human verification, never a finding.
          </div>
        </aside>
        <button type="button" className="sidebar-scrim" aria-label="Close navigation" tabIndex={-1} onClick={() => setNavOpen(false)} />
        <div className="content-col">
          <header className="topbar" data-testid="topbar">
            <button type="button" className="icon-btn topbar-menu" aria-label="Open navigation" aria-controls="app-sidebar" aria-expanded={navOpen}
              onClick={() => setNavOpen(true)} data-testid="nav-toggle">
              <Menu size={18} aria-hidden="true" />
            </button>
            <div className="topbar-crumbs"><Breadcrumbs items={crumbs} /></div>
            <div className="who" data-testid="current-user-info">
              <div className="who-text">
                <div className="who-name">{me?.display_name || me?.email}</div>
                <div className="who-role" data-testid="current-user-role">{ROLE_LABELS[me?.role] || "No role assigned"}</div>
              </div>
              {process.env.REACT_APP_UI_PREVIEW === "true" ? <span aria-hidden="true" style={{ width: 28, height: 28, borderRadius: "50%", background: "var(--accent, #9a3b2e)", display: "inline-block" }} /> : <UserButton />}
            </div>
          </header>
          <main className="main" data-testid="main-content"><Suspense fallback={<div className="route-loading" aria-busy="true"><Spinner label="Loading page" /></div>}><Outlet /></Suspense></main>
        </div>
      </div>
      <AppFooter />
    </div>
  );
}
