import { Link } from "react-router-dom";
import { SignOutButton } from "@clerk/react";
import { SyntheticBanner } from "./Layout";

export function SignedOutHome() {
  return (
    <div className="landing">
      <SyntheticBanner />
      <div className="landing-body">
        <div className="landing-copy">
          <p className="kicker">Public-works audit triage</p>
          <h1 className="display">MPLADS Risk Intelligence</h1>
          <p className="lede">
            A reviewer's workspace for constituency development works. It organises project, payment and progress
            records, highlights items that may need verification, and keeps an append-only trail of every action.
          </p>
          <ul className="landing-points">
            <li>Risk signals are prompts for human review, never findings.</li>
            <li>Access is limited to your assigned role, districts or agency.</li>
            <li>This deployment uses fictional, clearly labelled data only.</li>
          </ul>
          <Link to="/sign-in" className="btn btn-primary" data-testid="landing-sign-in-btn">Sign in with your account</Link>
        </div>
        <div className="landing-ledger" aria-hidden="true">
          {["INGESTION_CONFIRMED", "PROJECT_AGENCY_ASSIGNED", "USER_ACCESS_UPDATED", "INGESTION_PREVIEWED"].map((a, i) => (
            <div className="ledger-line" key={a} style={{ animationDelay: `${i * 120}ms` }}>
              <span className="mono small">#{String(1042 - i).padStart(5, "0")}</span>
              <span className="mono small">{a}</span>
              <span className="mono small muted">sha256 {["9f3a…c21e", "4b07…e9d0", "c1d8…77fa", "0e52…a3b4"][i]}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function AwaitingAccess({ me }) {
  return (
    <div className="landing">
      <SyntheticBanner />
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
  );
}

export function AccountProblem({ error }) {
  return (
    <div className="landing">
      <SyntheticBanner />
      <div className="center-card" data-testid="account-problem-screen">
        <p className="kicker">Access unavailable</p>
        <h1>{error?.code === "FORBIDDEN" ? "This account cannot access the workspace" : "Could not load your account"}</h1>
        <p className="muted">{error?.message}</p>
        <SignOutButton><button className="btn btn-ghost" data-testid="problem-sign-out-btn">Sign out</button></SignOutButton>
      </div>
    </div>
  );
}
