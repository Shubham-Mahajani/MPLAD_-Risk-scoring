import { NavLink, Outlet } from "react-router-dom";
import { UserButton } from "@clerk/react";
import { FileCheck2, FileSpreadsheet, FolderKanban, LayoutDashboard, ListOrdered, ScrollText, SearchCheck, ShieldAlert,
  Users } from "lucide-react";
import { ROLE_LABELS, useCan, useMe } from "./MeContext";

export function SyntheticBanner() {
  return (
    <div className="synthetic-banner" data-testid="synthetic-data-banner" role="note">
      <ShieldAlert size={14} />
      <span>Synthetic data — not connected to government systems. Risk signals require human verification.</span>
    </div>
  );
}

function NavItem({ to, icon: Icon, label, testId }) {
  return (
    <NavLink to={to} className={({ isActive }) => `nav-item${isActive ? " active" : ""}`} data-testid={testId}>
      <Icon size={16} strokeWidth={1.75} /> <span>{label}</span>
    </NavLink>
  );
}

export default function Layout() {
  const { me } = useMe();
  const can = useCan();
  return (
    <div className="shell">
      <SyntheticBanner />
      <div className="shell-body">
        <aside className="sidebar" data-testid="sidebar">
          <div className="brand">
            <span className="brand-mark">MRI</span>
            <div>
              <div className="brand-name">MPLADS Risk Intelligence</div>
              <div className="brand-sub">Audit-triage workspace</div>
            </div>
          </div>
          <nav className="nav">
            {can("dashboard.view") && <NavItem to="/dashboard" icon={LayoutDashboard} label="Dashboard" testId="nav-dashboard" />}
            {can("project.view") && <NavItem to="/projects" icon={FolderKanban} label="Project register" testId="nav-projects" />}
            {(can("risk.view") || can("risk.run")) && <NavItem to="/risk-queue" icon={ListOrdered} label="Risk review queue" testId="nav-risk-queue" />}
            {can("investigation.view") && <NavItem to="/investigations" icon={SearchCheck} label="Investigations" testId="nav-investigations" />}
            {can("evidence.view") && <NavItem to="/evidence" icon={FileCheck2} label="Evidence" testId="nav-evidence" />}
            {can("ingestion.upload") && <NavItem to="/ingestion" icon={FileSpreadsheet} label="Data ingestion" testId="nav-ingestion" />}
            {can("audit.view") && <NavItem to="/audit" icon={ScrollText} label="Audit trail" testId="nav-audit" />}
            {can("users.manage") && <NavItem to="/admin/users" icon={Users} label="Users & access" testId="nav-admin-users" />}
          </nav>
          <div className="sidebar-foot">
            <div className="who" data-testid="current-user-info">
              <UserButton />
              <div>
                <div className="who-name">{me?.display_name || me?.email}</div>
                <div className="who-role" data-testid="current-user-role">{ROLE_LABELS[me?.role] || "No role assigned"}</div>
              </div>
            </div>
          </div>
        </aside>
        <main className="main" data-testid="main-content"><Outlet /></main>
      </div>
    </div>
  );
}
