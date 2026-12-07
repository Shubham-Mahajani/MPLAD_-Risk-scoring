import { lazy, useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Show, SignIn, SignUp } from "@clerk/react";
import ClerkAuthProvider from "./components/auth/ClerkAuthProvider";
import Layout from "./app/Layout";
import { MeProvider, useMe } from "./app/MeContext";
import { useLang } from "./app/lang";
import { AccountProblem, AwaitingAccess, SignedOutHome } from "./app/Gates";
import { SyntheticBanner } from "./app/Layout";
import { LangToggle } from "./app/TopbarWidgets";
import { BrandMark, SkylineFooter, Spinner, ToastProvider } from "./shared/ui";

// Route-level code splitting: each page loads on first visit (Layout/gates stay eager).
// `loaders` keeps the import() thunk per route so chunks can be prefetched on idle / hover / focus
// (webpack dedupes the request, so the lazy() render path reuses the prefetched chunk).
const loaders = {};
function routeLazy(key, load) {
  loaders[key] = load;
  return lazy(load);
}
const ProjectsPage = routeLazy("projects", () => import("./features/projects/ProjectsPage"));
const ProjectDetailPage = routeLazy("projects/:id", () => import("./features/projects/ProjectDetailPage"));
const IngestionPage = routeLazy("ingestion", () => import("./features/ingestion/IngestionPage"));
const AuditPage = routeLazy("audit", () => import("./features/audit/AuditPage"));
const AdminUsersPage = routeLazy("admin", () => import("./features/admin/AdminUsersPage"));
const RiskQueuePage = routeLazy("risk-queue", () => import("./features/risk/RiskQueuePage"));
const DashboardPage = routeLazy("dashboard", () => import("./features/dashboard/DashboardPage"));
const InvestigationsPage = routeLazy("investigations", () => import("./features/investigations/InvestigationsPage"));
const InvestigationDetailPage = routeLazy("investigations/:id", () => import("./features/investigations/InvestigationDetailPage"));
const EvidencePage = routeLazy("evidence", () => import("./features/evidence/EvidencePage"));
const VerificationPage = routeLazy("verification", () => import("./features/verification/VerificationPage"));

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
  return routeLazy(key.split("/")[0], () => {
    const found = optionalPages.keys().find((k) => k === `./${key}.jsx` || k === `./${key}.js`);
    return found ? optionalPages(found) : Promise.resolve({ default: () => <ComingSoon name={name} /> });
  });
}
// Prefetching never throws and is skipped on Save-Data / slow connections.
const warmed = new Set();
function warm(key) {
  const load = loaders[key];
  if (!load || warmed.has(key)) return;
  warmed.add(key);
  Promise.resolve().then(load).catch(() => warmed.delete(key));
}
function routeKey(pathname) {
  const seg = pathname.split("/").filter(Boolean);
  if (!seg.length) return null;
  if (seg[0] === "admin") return "admin";
  if (seg[0] === "projects" && seg[1]) return "projects/:id";
  if (seg[0] === "investigations" && seg[1]) return "investigations/:id";
  return seg[0];
}
// Most likely next routes per page, warmed first.
const NEXT = {
  home: ["dashboard", "projects", "risk-queue"],
  dashboard: ["risk-queue", "projects"],
  projects: ["projects/:id", "risk-queue", "verification"],
  "risk-queue": ["projects/:id", "projects"],
  audit: ["projects"],
  admin: ["audit"],
};
function RoutePrefetch() {
  const { pathname } = useLocation();
  useEffect(() => {
    const conn = navigator.connection;
    if (conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || ""))) return undefined;
    const idle = window.requestIdleCallback || ((fn) => window.setTimeout(fn, 600));
    const cancel = window.cancelIdleCallback || window.clearTimeout;
    const here = routeKey(pathname);
    const queue = [...(NEXT[here] || []), ...Object.keys(loaders)];
    let i = 0;
    let h;
    const step = () => {
      if (i >= queue.length) return;
      warm(queue[i++]);
      h = idle(step, { timeout: 3000 });
    };
    // Never compete with the page being opened: wait for the load event plus a settle delay (the page's own chunk and first data are
    // requested before this), then warm one chunk per idle slot.
    let timer;
    const begin = () => { timer = window.setTimeout(() => { h = idle(step, { timeout: 3000 }); }, document.readyState === "complete" && window.performance.now() > 5000 ? 400 : 1500); };
    if (document.readyState === "complete") begin(); else window.addEventListener("load", begin, { once: true });
    return () => { window.removeEventListener("load", begin); window.clearTimeout(timer); if (h) cancel(h); };
  }, [pathname]);
  useEffect(() => {
    const intent = (e) => {
      const a = e.target && e.target.closest ? e.target.closest("a[href^='/']") : null;
      if (!a) return;
      const k = routeKey(a.getAttribute("href").split(/[?#]/)[0]);
      if (k) warm(k);
    };
    document.addEventListener("pointerover", intent, { passive: true });
    document.addEventListener("pointerdown", intent, { passive: true });
    document.addEventListener("touchstart", intent, { passive: true });
    document.addEventListener("focusin", intent);
    return () => {
      document.removeEventListener("pointerover", intent);
      document.removeEventListener("pointerdown", intent);
      document.removeEventListener("touchstart", intent);
      document.removeEventListener("focusin", intent);
    };
  }, []);
  return null;
}

const HomePage = safeLazy("home/HomePage", "Home");
const HelpPage = safeLazy("help/HelpPage", "Help & guardrails");
const MapPage = safeLazy("map/MapPage", "District map");

// Startup waterfall breaker: fetch the chunk of the route being opened now, in parallel with Clerk / config / /auth/me
// (the signed-in shell would otherwise request it only after /auth/me resolves). "/" lands on /home for every role with access.
if (typeof window !== "undefined") {
  const first = routeKey(window.location.pathname) || "home";
  if (!/^sign-(in|up)$/.test(first)) warm(loaders[first] ? first : "home");
}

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
    <>
    <RoutePrefetch />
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
        <Route path="verification" element={<VerificationPage />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="investigations" element={<InvestigationsPage />} />
        <Route path="investigations/:investigationId" element={<InvestigationDetailPage />} />
        <Route path="evidence" element={<EvidencePage />} />
        <Route path="audit" element={<AuditPage />} />
        <Route path="admin/users" element={<AdminUsersPage />} />
        <Route path="*" element={<Navigate to={home} replace />} />
      </Route>
    </Routes>
    </>
  );
}

function AuthPage({ children }) {
  const { t } = useLang();
  return (
    <div className="auth-page">
      <a href="#main-content" className="skip-link">{t("skip")}</a>
      <SyntheticBanner />
      <main className="auth-main" id="main-content" tabIndex={-1}>
        <div style={{ alignSelf: "flex-end" }}><LangToggle /></div>
        <div className="auth-brand">
          <BrandMark size={44} />
          <div>
            <div className="brand-name">{t("appTitle")}</div>
            <div className="brand-sub">{t("brandSub")}</div>
          </div>
        </div>
        {children}
      </main>
      <SkylineFooter />
    </div>
  );
}

export default function App() {
  if (PREVIEW) {
    return (
      <BrowserRouter future={{ v7_startTransition: true }}>
        <ToastProvider><PreviewShell><Workspace /></PreviewShell></ToastProvider>
      </BrowserRouter>
    );
  }
  return (
    <BrowserRouter future={{ v7_startTransition: true }}>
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
