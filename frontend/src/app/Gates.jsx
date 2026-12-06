import { Link } from "react-router-dom";
import { SignOutButton } from "@clerk/react";
import { Database, Gauge, Gavel, ListChecks, LockKeyhole, ShieldCheck, Upload } from "lucide-react";
import { SyntheticBanner } from "./Layout";
import { useLang } from "./lang";
import { BrandMark, SkylineFooter } from "../shared/ui";
import { LangToggle } from "./TopbarWidgets";

const FEATURE_ITEMS = [
  { icon: Database, titleKey: "gateTile1Title", textKey: "gateTile1Body" },
  { icon: Gauge, titleKey: "gateTile2Title", textKey: "gateTile2Body" },
  { icon: Gavel, titleKey: "gateTile3Title", textKey: "gateTile3Body" },
  { icon: ListChecks, titleKey: "gateTile4Title", textKey: "gateTile4Body" },
];

const STEP_ITEMS = [
  { icon: Upload, titleKey: "gateStep1Title", textKey: "gateStep1Body" },
  { icon: Gauge, titleKey: "gateStep2Title", textKey: "gateStep2Body" },
  { icon: ShieldCheck, titleKey: "gateStep3Title", textKey: "gateStep3Body" },
];

function GateBar() {
  const { t } = useLang();
  return (
    <header className="landing-nav">
      <div className="landing-brand">
        <BrandMark size={40} />
        <div>
          <div className="brand-name">{t("appTitle")}</div>
          <div className="brand-sub" style={{ color: "var(--muted)" }}>{t("brandSub")}</div>
        </div>
      </div>
      <LangToggle />
    </header>
  );
}

export function SignedOutHome() {
  const { t } = useLang();
  return (
    <div className="landing" data-testid="signed-out-home">
      <a href="#main-content" className="skip-link">{t("skip")}</a>
      <SyntheticBanner />
      <header className="landing-nav">
        <div className="landing-brand">
          <BrandMark size={40} />
          <div>
            <div className="brand-name">{t("appTitle")}</div>
            <div className="brand-sub" style={{ color: "var(--muted)" }}>{t("brandSub")}</div>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <LangToggle />
          <Link to="/sign-in" className="btn btn-ghost" data-testid="landing-nav-sign-in">{t("gateSignIn")}</Link>
        </div>
      </header>
      <main id="main-content" tabIndex={-1}>
      <div className="landing-body">
        <div className="landing-copy">
          <p className="kicker">{t("gateKicker")}</p>
          <h1 className="display">{t("gateTitleStart")}<em>{t("gateTitleEm")}</em>{t("gateTitleEnd")}</h1>
          <p className="lede">{t("gateLede")}</p>
          <ul className="landing-points">
            <li>{t("gatePoint1")}</li>
            <li>{t("gatePoint2")}</li>
            <li>{t("gatePoint3")}</li>
          </ul>
          <div className="landing-cta">
            <Link to="/sign-in" className="btn btn-primary btn-lg" data-testid="landing-sign-in-btn">{t("gateSignInCta")}</Link>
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
        <p className="kicker">{t("gateFeaturesKicker")}</p>
        <h2 id="features-h">{t("gateWhatTitle")}</h2>
        <p className="lead">{t("gateWhatLead")}</p>
        <div className="tile-grid">
          {FEATURE_ITEMS.map(({ icon: Icon, titleKey, textKey }) => (
            <div className="tile" key={titleKey}>
              <span className="tile-icon"><Icon size={20} aria-hidden="true" /></span>
              <h3>{t(titleKey)}</h3>
              <p>{t(textKey)}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="landing-section" aria-labelledby="how-h">
        <p className="kicker">{t("gateHowKicker")}</p>
        <h2 id="how-h">{t("gateHowTitle")}</h2>
        <p className="lead">{t("gateHowLead")}</p>
        <div className="tile-grid">
          {STEP_ITEMS.map(({ icon: Icon, titleKey, textKey }, i) => (
            <div className="tile" key={titleKey}>
              <span className="tile-icon"><Icon size={20} aria-hidden="true" /></span>
              <h3>{i + 1}. {t(titleKey)}</h3>
              <p>{t(textKey)}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="landing-section" style={{ paddingTop: 0 }} aria-label={t("gateGuardrailsAria")}>
        <div className="guardrail-note" data-testid="guardrail-note">
          <LockKeyhole size={22} aria-hidden="true" />
          <p>
            <strong>{t("gateGuardrailsHeading")}</strong> {t("gateGuardrailBody")}
          </p>
        </div>
      </section>
      </main>

      <SkylineFooter />
      <footer className="footer-base">
        <strong>{t("appTitle")}</strong> &middot; {t("footerNote")} &copy; {new Date().getFullYear()}
      </footer>
    </div>
  );
}

export function AwaitingAccess({ me }) {
  const { t } = useLang();
  return (
    <div className="landing">
      <a href="#main-content" className="skip-link">{t("skip")}</a>
      <SyntheticBanner />
      <GateBar />
      <main className="gate-wrap" id="main-content" tabIndex={-1}>
        <div className="center-card" data-testid="awaiting-access-screen">
          <p className="kicker">{t("gateAwaitingKicker")}</p>
          <h1>{t("gateAwaitingTitle")}</h1>
          <p className="muted">{t("gateAwaitingBody", { email: me?.email || "" })}</p>
          <SignOutButton><button className="btn btn-ghost" data-testid="awaiting-sign-out-btn">{t("signOut")}</button></SignOutButton>
        </div>
      </main>
      <SkylineFooter />
    </div>
  );
}

export function AccountProblem({ error }) {
  const { t } = useLang();
  return (
    <div className="landing">
      <a href="#main-content" className="skip-link">{t("skip")}</a>
      <SyntheticBanner />
      <GateBar />
      <main className="gate-wrap" id="main-content" tabIndex={-1}>
        <div className="center-card" data-testid="account-problem-screen">
          <p className="kicker">{t("gateProblemKicker")}</p>
          <h1>{error?.code === "FORBIDDEN" ? t("gateProblemForbidden") : t("gateProblemGeneric")}</h1>
          <p className="muted">{error?.message}</p>
          <SignOutButton><button className="btn btn-ghost" data-testid="problem-sign-out-btn">{t("signOut")}</button></SignOutButton>
        </div>
      </main>
      <SkylineFooter />
    </div>
  );
}
