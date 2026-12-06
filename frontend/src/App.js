import { lazy } from "react";
import { Link } from "react-router-dom";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Show, SignIn, SignUp } from "@clerk/react";
import ClerkAuthProvider from "./components/auth/ClerkAuthProvider";
import Layout from "./app/Layout";
import { MeProvider, useMe } from "./app/MeContext";
import { useLang } from "./app/lang";
import { AccountProblem, AwaitingAccess, SignedOutHome } from "./app/Gates";
import { SyntheticBanner } from "./app/Layout";
import { BrandMark, SkylineFooter, Spinner, ToastProvider } from "./shared/ui";

// Route-level code splitting: each page loads on first visit (Layout/gates stay eager).
const ProjectsPage = lazy(() => import("./features/projects/ProjectsPage"));
const ProjectDetailPage = lazy(() => import("./features/projects/ProjectDetailPage"));
const IngestionPage = lazy(() => import("./features/ingestion/IngestionPage"));
const AuditPage = lazy(() => import("./features/audit/AuditPage"));
const AdminUsersPage = lazy(() => import("./features/admin/AdminUsersPage"));
const RiskQueuePage = lazy(() => import("./features/risk/RiskQueuePage"));
const DashboardPage = lazy(() => import("./features/dashboard/DashboardPage"));
const InvestigationsPage = lazy(() => import("./features/investigations/InvestigationsPage"));
const InvestigationDetailPage = lazy(() => import("./features/investigations/InvestigationDetailPage"));
const EvidencePage = lazy(() => import("./features/evidence/EvidencePage"));

// Pages owned by other agents may not exist yet: resolve them lazily from a context so a missing file never breaks the build.
const optionalPages = require.context("./features", true, /^\.\/(home\/HomePage|help\/HelpPage|map\/MapPage)\.jsx?$/, "lazy");
function ComingSoon({ name }) {
  const { t } = useLang();
  return (
    <div className="page" data-testid="coming-soon">
      <h1>{name}</h1>
      <p className="muted">{t("comingSoonBody")}</p>
      <Link to="/dashboard" className="btn btn-ghost">{t("goToDashboard")}</Link>
    </div>
  );
}
function safeLazy(key, name) {
  return lazy(() => {
    const found = optionalPages.keys().find((k) => k === `./${key}.jsx` || k === `./${key}.js`);
    return found ? optionalPages(found) : Promise.resolve({ default: () => <ComingSoon name={name} /> });
  });
}
const HomePage = safeLazy("home/HomePage", "Home");
const HelpPage = safeLazy("help/HelpPage", "Help & guardrails");
const MapPage = safeLazy("map/MapPage", "District map");

// Dev-only UI preview (REACT_APP_UI_PREVIEW=true): no Clerk, mock API, role switcher. Dead code in normal builds.
const PREVIEW = process.env.REACT_APP_UI_PREVIEW === "true";
const PreviewShell = PREVIEW ? require("./preview/PreviewShell").default : null;

function Workspace() {
  const { me, error, loading } = useMe();
  const { t } = useLang();
  if (loading) return <div className="landing"><SyntheticBanner /><div className="gate-wrap"><div className="center-card"><Spinner label={t("loadingAccess")} /></div></div></div>;
  if (error) return <AccountProblem error={error} />;
  if (me.access_pending) return <AwaitingAccess me={me} />;
  const home = me.permissions.some((p) => ["dashboard.view", "project.view", "audit.view"].includes(p)) ? "/home" : "/help";
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Navigate to={home} replace />} />
        <Route path="home" element={<HomePage />} />
        <Route path="help" element={<HelpPage />} />
        <Route path="map" element={<MapPage />} />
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
  const { t } = useLang();
  return (
    <div className="auth-page">
      <SyntheticBanner />
      <div className="auth-main">
        <div className="auth-brand">
          <BrandMark size={44} />
          <div>
            <div className="brand-name">{t("appTitle")}</div>
            <div className="brand-sub">{t("brandSub")}</div>
          </div>
        </div>
        {children}
      </div>
      <SkylineFooter />
    </div>
  );
}

export default function App() {
  if (PREVIEW) {
    return (
      <BrowserRouter>
        <ToastProvider><PreviewShell><Workspace /></PreviewShell></ToastProvider>
      </BrowserRouter>
    );
  }
  return (
    <BrowserRouter>
      <ToastProvider>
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
      </ToastProvider>
    </BrowserRouter>
  );
}
