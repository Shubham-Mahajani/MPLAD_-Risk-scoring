import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Show, SignIn, SignUp } from "@clerk/react";
import ClerkAuthProvider from "./components/auth/ClerkAuthProvider";
import Layout from "./app/Layout";
import { MeProvider, useMe } from "./app/MeContext";
import { AccountProblem, AwaitingAccess, SignedOutHome } from "./app/Gates";
import { Spinner } from "./shared/ui";
import ProjectsPage from "./features/projects/ProjectsPage";
import ProjectDetailPage from "./features/projects/ProjectDetailPage";
import IngestionPage from "./features/ingestion/IngestionPage";
import AuditPage from "./features/audit/AuditPage";
import AdminUsersPage from "./features/admin/AdminUsersPage";
import RiskQueuePage from "./features/risk/RiskQueuePage";
import DashboardPage from "./features/dashboard/DashboardPage";
import InvestigationsPage from "./features/investigations/InvestigationsPage";
import InvestigationDetailPage from "./features/investigations/InvestigationDetailPage";
import EvidencePage from "./features/evidence/EvidencePage";

function Workspace() {
  const { me, error, loading } = useMe();
  if (loading) return <div className="center-card"><Spinner label="Loading your access" /></div>;
  if (error) return <AccountProblem error={error} />;
  if (me.access_pending) return <AwaitingAccess me={me} />;
  const home = me.permissions.includes("project.view") ? "/projects" : "/audit";
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Navigate to={home} replace />} />
        <Route path="projects" element={<ProjectsPage />} />
        <Route path="projects/:projectId" element={<ProjectDetailPage />} />
        <Route path="ingestion" element={<IngestionPage />} />
        <Route path="ingestion/:batchId" element={<IngestionPage />} />
        <Route path="risk-queue" element={<RiskQueuePage />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="investigations" element={<InvestigationsPage />} />
        <Route path="investigations/:investigationId" element={<InvestigationDetailPage />} />
        <Route path="evidence" element={<EvidencePage />} />
        <Route path="audit" element={<AuditPage />} />
        <Route path="admin/users" element={<AdminUsersPage />} />
        <Route path="*" element={<Navigate to={home} replace />} />
      </Route>
    </Routes>
  );
}

function AuthPage({ children }) {
  return <div className="auth-page">{children}</div>;
}

export default function App() {
  return (
    <BrowserRouter>
      <ClerkAuthProvider>
        <Routes>
          <Route path="/sign-in/*" element={<AuthPage><SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" withSignUp /></AuthPage>} />
          <Route path="/sign-up/*" element={<AuthPage><SignUp routing="path" path="/sign-up" signInUrl="/sign-in" /></AuthPage>} />
          <Route
            path="/*"
            element={
              <>
                <Show when="signed-in"><MeProvider><Workspace /></MeProvider></Show>
                <Show when="signed-out"><SignedOutHome /></Show>
              </>
            }
          />
        </Routes>
      </ClerkAuthProvider>
    </BrowserRouter>
  );
}
