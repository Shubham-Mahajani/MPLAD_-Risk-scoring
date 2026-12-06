import { Link } from "react-router-dom";
import { SignOutButton } from "@clerk/react";
import { Database, Gauge, Gavel, ListChecks, LockKeyhole, ShieldCheck, Upload } from "lucide-react";
import { SyntheticBanner } from "./Layout";
import { BrandMark, SkylineFooter } from "../shared/ui";

const FEATURES = [
  { icon: Database, title: "Organised project register", text: "Projects, payments and progress records in one scoped, searchable register with import history." },
  { icon: Gauge, title: "Explainable risk signals", text: "Each detector shows what it saw, its coverage and caveats. Missing data is shown as low coverage, never as low risk." },
  { icon: Gavel, title: "Investigations & evidence", text: "Open a review, attach evidence, and record reviewer decisions with a clear chain of custody." },
  { icon: ListChecks, title: "Append-only audit trail", text: "Every consequential action is recorded with a hash so reviews can be reconstructed later." },
];

const STEPS = [
  { icon: Upload, title: "Import records", text: "Upload a workbook, preview the changes and confirm only what you have verified." },
  { icon: Gauge, title: "Review risk signals", text: "Work through the review queue, ordered by potential anomaly and data coverage." },
  { icon: ShieldCheck, title: "Verify and decide", text: "A human reviewer verifies each item, records the outcome and attaches evidence." },
];

function GateBar() {
  return (
    <div className="landing-nav">
      <div className="landing-brand">
        <BrandMark size={40} />
        <div>
          <div className="brand-name">MPLADS Risk Intelligence</div>
          <div className="brand-sub" style={{ color: "var(--muted)" }}>Audit-triage workspace</div>
        </div>
      </div>
    </div>
  );
}

export function SignedOutHome() {
  return (
    <div className="landing" data-testid="signed-out-home">
      <SyntheticBanner />
      <div className="landing-nav">
        <div className="landing-brand">
          <BrandMark size={40} />
          <div>
            <div className="brand-name">MPLADS Risk Intelligence</div>
            <div className="brand-sub" style={{ color: "var(--muted)" }}>Audit-triage workspace</div>
          </div>
        </div>
        <Link to="/sign-in" className="btn btn-ghost" data-testid="landing-nav-sign-in">Sign in</Link>
      </div>
      <div className="landing-body">
        <div className="landing-copy">
          <p className="kicker">Public-works audit triage</p>
          <h1 className="display">Risk signals for development works, <em>verified by people</em>.</h1>
          <p className="lede">
            A reviewer's workspace for constituency development works. It organises project, payment and progress
            records, highlights items that may need verification, and keeps an append-only trail of every action.
          </p>
          <ul className="landing-points">
            <li>Risk signals are prompts for human review, never findings.</li>
            <li>Access is limited to your assigned role, districts or agency.</li>
            <li>This deployment uses fictional, clearly labelled data only.</li>
          </ul>
          <div className="landing-cta">
            <Link to="/sign-in" className="btn btn-primary btn-lg" data-testid="landing-sign-in-btn">Sign in with your account</Link>
          </div>
        </div>
        <div className="landing-ledger" aria-hidden="true">
          {["INGESTION_CONFIRMED", "PROJECT_AGENCY_ASSIGNED", "USER_ACCESS_UPDATED", "INGESTION_PREVIEWED"].map((a, i) => (
            <div className="ledger-line" key={a} style={{ animationDelay: `${i * 120}ms` }}>
              <span className="mono small">#{String(1042 - i).padStart(5, "0")}</span>
              <span className="mono small">{a}</span>
              <span className="mono small" style={{ color: "var(--sidebar-muted)" }}>sha256 {["9f3a…c21e", "4b07…e9d0", "c1d8…77fa", "0e52…a3b4"][i]}</span>
            </div>
          ))}
        </div>
      </div>

      <section className="landing-section alt" aria-labelledby="features-h">
        <p className="kicker">What it does</p>
        <h2 id="features-h">One workspace for review, evidence and accountability</h2>
        <p className="lead">Built for MP offices, district authorities, implementing agencies and auditors, each seeing only what their role allows.</p>
        <div className="tile-grid">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <div className="tile" key={title}>
              <span className="tile-icon"><Icon size={20} aria-hidden="true" /></span>
              <h3>{title}</h3>
              <p>{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="landing-section" aria-labelledby="how-h">
        <p className="kicker">How it works</p>
        <h2 id="how-h">From records to a reviewed decision</h2>
        <p className="lead">Three steps, with a person in charge at every one.</p>
        <div className="tile-grid">
          {STEPS.map(({ icon: Icon, title, text }, i) => (
            <div className="tile" key={title}>
              <span className="tile-icon"><Icon size={20} aria-hidden="true" /></span>
              <h3>{i + 1}. {title}</h3>
              <p>{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="landing-section" style={{ paddingTop: 0 }} aria-label="Guardrails">
        <div className="guardrail-note" data-testid="guardrail-note">
          <LockKeyhole size={22} aria-hidden="true" />
          <p>
            <strong>Guardrails.</strong> This is decision-support software. A risk signal indicates a potential anomaly that
            requires verification; it is not a fraud verdict. Data shown here is synthetic and the platform is not
            connected to any government system.
          </p>
        </div>
      </section>

      <SkylineFooter />
      <div className="footer-base">
        <strong>MPLADS Risk Intelligence</strong> &middot; Synthetic demonstration data. &copy; {new Date().getFullYear()}
      </div>
    </div>
  );
}

export function AwaitingAccess({ me }) {
  return (
    <div className="landing">
      <SyntheticBanner />
      <GateBar />
      <div className="gate-wrap">
        <div className="center-card" data-testid="awaiting-access-screen">
          <p className="kicker">Access pending</p>
          <h1>Your account is awaiting access</h1>
          <p className="muted">
            You are signed in as <strong>{me?.email}</strong>. The Platform Administrator must assign your role and
            scope (districts or agency) before you can see any project data.
          </p>
          <SignOutButton><button className="btn btn-ghost" data-testid="awaiting-sign-out-btn">Sign out</button></SignOutButton>
        </div>
      </div>
      <SkylineFooter />
    </div>
  );
}

export function AccountProblem({ error }) {
  return (
    <div className="landing">
      <SyntheticBanner />
      <GateBar />
      <div className="gate-wrap">
        <div className="center-card" data-testid="account-problem-screen">
          <p className="kicker">Access unavailable</p>
          <h1>{error?.code === "FORBIDDEN" ? "This account cannot access the workspace" : "Could not load your account"}</h1>
          <p className="muted">{error?.message}</p>
          <SignOutButton><button className="btn btn-ghost" data-testid="problem-sign-out-btn">Sign out</button></SignOutButton>
        </div>
      </div>
      <SkylineFooter />
    </div>
  );
}
