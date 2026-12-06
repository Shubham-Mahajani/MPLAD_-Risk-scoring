import { Link } from "react-router-dom";
import { useLang } from "../app/lang";
import "./shell.css";

/* Brand mark, hand-built monument skyline and application footer. No external assets. */

export function BrandMark({ size = 40 }) {
  const { t } = useLang();
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" role="img" aria-label={t("appTitle")} className="brand-mark">
      <circle cx="24" cy="24" r="23" fill="#8f3a2c" />
      <circle cx="24" cy="24" r="20.5" fill="none" stroke="#f3d9c9" strokeWidth="1" opacity="0.6" />
      {/* gateway arch */}
      <path d="M13 36V22a11 11 0 0 1 22 0v14h-5V23a6 6 0 0 0-12 0v13z" fill="#fdf3ea" />
      {/* signal bars */}
      <rect x="21.5" y="28" width="2.4" height="8" rx="1" fill="#e08a2c" />
      <rect x="25.5" y="24" width="2.4" height="12" rx="1" fill="#e08a2c" />
    </svg>
  );
}

const Dome = ({ cx, y, r }) => (
  <g>
    <path d={`M${cx - r} ${y}C${cx - r} ${y - r * 1.1} ${cx - r * 0.35} ${y - r * 1.5} ${cx} ${y - r * 2}C${cx + r * 0.35} ${y - r * 1.5} ${cx + r} ${y - r * 1.1} ${cx + r} ${y}Z`} />
    <rect x={cx - 1} y={y - r * 2 - 9} width="2" height="10" />
  </g>
);

const Merlons = ({ x0, x1, y, w = 8, gap = 6, h = 7 }) => {
  const out = [];
  for (let x = x0; x + w <= x1; x += w + gap) out.push(<rect key={x} x={x} y={y - h} width={w} height={h} />);
  return <g>{out}</g>;
};

const Chhatri = ({ cx, y, w = 22 }) => (
  <g>
    <rect x={cx - w / 2} y={y - 3} width={w} height="3" />
    {[-1, -0.33, 0.33, 1].map((k) => <rect key={k} x={cx + (k * w) / 2 - 1.2} y={y - 15} width="2.4" height="12" />)}
    <rect x={cx - w / 2 - 1} y={y - 18} width={w + 2} height="3" />
    <Dome cx={cx} y={y - 18} r={w * 0.38} />
  </g>
);

const Minaret = ({ x, y, w = 10, h = 90 }) => (
  <g>
    <rect x={x - w / 2} y={y - h} width={w} height={h} />
    <rect x={x - w / 2 - 3} y={y - h * 0.62} width={w + 6} height="3" />
    <rect x={x - w / 2 - 3} y={y - h} width={w + 6} height="3" />
    <Dome cx={x} y={y - h} r={w * 0.62} />
  </g>
);

function Qutub({ x, y }) {
  // five tapering tiers with balconies and a cupola
  const tiers = [[40, 33, 42], [33, 27, 34], [27, 22, 28], [22, 18, 22], [18, 15, 16]];
  let cy = y;
  const parts = [];
  tiers.forEach(([bw, tw, h], i) => {
    parts.push(<path key={`t${i}`} d={`M${x - bw / 2} ${cy}L${x - tw / 2} ${cy - h}H${x + tw / 2}L${x + bw / 2} ${cy}Z`} />);
    cy -= h;
    parts.push(<rect key={`b${i}`} x={x - tw / 2 - 4} y={cy - 2} width={tw + 8} height="4" />);
  });
  parts.push(<Dome key="d" cx={x} y={cy - 2} r={8} />);
  return <g>{parts}</g>;
}

function Gateway({ x, y, w = 96, h = 84 }) {
  const aw = w * 0.4;
  const cx = x + w / 2;
  return (
    <g>
      <path fillRule="evenodd" d={`M${x} ${y}V${y - h}H${x + w}V${y}H${cx + aw / 2}V${y - h * 0.58}A${aw / 2} ${aw / 2} 0 0 0 ${cx - aw / 2} ${y - h * 0.58}V${y}Z`} />
      <rect x={x - 5} y={y - h - 6} width={w + 10} height="8" />
      <rect x={x + 8} y={y - h - 12} width={w - 16} height="6" />
    </g>
  );
}

export function SkylineFooter({ className = "" }) {
  return (
    <div className={`skyline-wrap ${className}`} aria-hidden="true" data-testid="skyline">
      <svg className="skyline" viewBox="0 0 1200 190" preserveAspectRatio="xMidYMax slice" focusable="false">
        {/* far layer: soft sand */}
        <g fill="#e6c3a9" opacity="0.75">
          <Dome cx={90} y={150} r={30} />
          <Minaret x={150} y={150} w={8} h={72} />
          <Dome cx={330} y={150} r={22} />
          <Minaret x={470} y={150} w={8} h={80} />
          <Dome cx={690} y={150} r={26} />
          <Minaret x={760} y={150} w={8} h={66} />
          <Dome cx={1010} y={150} r={30} />
          <Minaret x={1090} y={150} w={8} h={78} />
          <Dome cx={1170} y={150} r={20} />
        </g>
        {/* mid layer: clay */}
        <g fill="#c98a70">
          <rect x="360" y="116" width="120" height="40" />
          <Merlons x0={360} x1={480} y={116} />
          <Chhatri cx={375} y={116} w={18} />
          <Chhatri cx={465} y={116} w={18} />
          <rect x="930" y="108" width="120" height="48" />
          <Dome cx={990} y={108} r={26} />
          <Minaret x={940} y={150} w={8} h={70} />
          <Minaret x={1040} y={150} w={8} h={70} />
        </g>
        {/* near layer: terracotta / maroon */}
        <g fill="#8f3a2c">
          {/* red-fort style wall with towers */}
          <rect x="0" y="118" width="330" height="40" />
          <Merlons x0={0} x1={330} y={118} w={10} gap={7} h={9} />
          <rect x="40" y="92" width="44" height="66" />
          <Chhatri cx={62} y={92} w={30} />
          <rect x="246" y="92" width="44" height="66" />
          <Chhatri cx={268} y={92} w={30} />
          <path fillRule="evenodd" d="M130 158V128a22 22 0 0 1 44 0v30z M144 158V133a8 8 0 0 1 16 0v25z" />
          <rect x="120" y="106" width="64" height="10" />
          <Chhatri cx={152} y={106} w={26} />
          {/* tower */}
          <Qutub x={420} y={158} />
          {/* tomb with four minarets */}
          <rect x="540" y="112" width="150" height="46" />
          <rect x="560" y="100" width="110" height="14" />
          <Dome cx={615} y={100} r={38} />
          <Dome cx={560} y={112} r={11} />
          <Dome cx={670} y={112} r={11} />
          <path fillRule="evenodd" d="M590 158V132a25 25 0 0 1 50 0v26z M601 158V135a14 14 0 0 1 28 0v23z" />
          <Minaret x={528} y={158} w={11} h={92} />
          <Minaret x={702} y={158} w={11} h={92} />
          {/* gateway arch */}
          <Gateway x={780} y={158} w={100} h={86} />
          {/* right: haveli cluster */}
          <rect x="1100" y="118" width="100" height="40" />
          <Merlons x0={1100} x1={1200} y={118} w={9} gap={6} h={8} />
          <Chhatri cx={1130} y={118} w={22} />
          <Chhatri cx={1175} y={118} w={22} />
        </g>
        {/* ground */}
        <rect x="0" y="156" width="1200" height="34" fill="#6e231b" />
        <rect x="0" y="156" width="1200" height="2" fill="#e08a2c" opacity="0.7" />
      </svg>
    </div>
  );
}

const fire = (name) => () => window.dispatchEvent(new Event(name));

export function AppFooter() {
  const { t } = useLang();
  return (
    <footer className="app-footer sf" data-testid="app-footer" aria-label={t("footerNav")}>
      <div className="sf-main">
        <div className="sf-brand">
          <BrandMark size={40} />
          <div>
            <div className="sf-name">{t("appTitle")}</div>
            <div className="sf-sub">{t("brandSub")}</div>
            <p className="sf-guard">{t("footerGuard")}</p>
          </div>
        </div>
        <nav className="sf-cols" aria-label={t("footerNav")}>
          <div className="sf-col">
            <h2>{t("footerPlatformHeading")}</h2>
            <ul>
              <li><Link to="/home">{t("home")}</Link></li>
              <li><Link to="/help">{t("help")}</Link></li>
              <li><Link to="/help#scoring">{t("footerHowScoringWorks")}</Link></li>
            </ul>
          </div>
          <div className="sf-col">
            <h2>{t("footerGuardrailsHeading")}</h2>
            <ul>
              <li><Link to="/help#responsible-ai">{t("footerResponsibleAi")}</Link></li>
              <li><Link to="/help#scoring">{t("footerSignalsNotVerdicts")}</Link></li>
            </ul>
          </div>
          <div className="sf-col">
            <h2>{t("roles")}</h2>
            <ul>
              <li><button type="button" onClick={fire("mplads:roles")}>{t("footerWhoCanSeeWhat")}</button></li>
              <li><Link to="/help#roles">{t("footerRoleGuide")}</Link></li>
            </ul>
          </div>
          <div className="sf-col">
            <h2>{t("footerAccessHeading")}</h2>
            <ul>
              <li><Link to="/help#accessibility">{t("footerAccessibilityStatement")}</Link></li>
              <li><button type="button" onClick={fire("mplads:shortcuts")}>{t("shortcuts")}</button></li>
            </ul>
          </div>
        </nav>
      </div>
      <div className="sf-skyline"><SkylineFooter /></div>
      <div className="sf-base">
        <span><strong>{t("appTitle")}</strong> &middot; {t("footerNote")}</span>
        <span>&copy; {new Date().getFullYear()} {t("appTitle")}. {t("rights")}</span>
      </div>
    </footer>
  );
}
