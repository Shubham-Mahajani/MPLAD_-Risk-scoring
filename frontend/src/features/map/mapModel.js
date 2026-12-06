// Pure helpers for the schematic district map. No geography: tiles are laid out from the district list.
import { getLang, tr } from "../../app/lang";

export const METRICS = [
  { id: "priority", label: "Review priority (HIGH+CRITICAL share)", short: "Review priority" },
  { id: "projects", label: "Projects", short: "Projects" },
  { id: "sanctioned", label: "Sanctioned amount", short: "Sanctioned" },
  { id: "coverage", label: "Data coverage", short: "Coverage" },
];

export function getMetrics(lang = getLang()) {
  return [
    { id: "priority", label: tr("mapMetricPriority", null, lang), short: tr("mapMetricPriorityShort", null, lang) },
    { id: "projects", label: tr("mapMetricProjects", null, lang), short: tr("mapMetricProjects", null, lang) },
    { id: "sanctioned", label: tr("mapMetricSanctioned", null, lang), short: tr("mapMetricSanctionedShort", null, lang) },
    { id: "coverage", label: tr("mapMetricCoverage", null, lang), short: tr("mapMetricCoverageShort", null, lang) },
  ];
}

const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export function enrich(d) {
  const b = d.risk_bands || {};
  const hasBands = Object.keys(b).length > 0;
  const total = n(d.projects_total);
  const assessed = n(b.LOW) + n(b.MEDIUM) + n(b.HIGH) + n(b.CRITICAL);
  const hc = n(b.HIGH) + n(b.CRITICAL);
  return {
    id: d.district_id, name: d.district_name || d.district_id, total, sanctioned: n(d.total_sanctioned),
    bands: { LOW: n(b.LOW), MEDIUM: n(b.MEDIUM), HIGH: n(b.HIGH), CRITICAL: n(b.CRITICAL) },
    notAssessed: Math.max(0, total - assessed), hasBands, assessed, hc,
    share: hasBands && assessed > 0 ? hc / assessed : null,
    coverage: hasBands && total > 0 ? assessed / total : null,
    smallN: hasBands && assessed < 5,
  };
}

export function metricValue(row, metric) {
  if (metric === "priority") return row.share;
  if (metric === "projects") return row.total;
  if (metric === "sanctioned") return row.sanctioned;
  return row.coverage;
}

export const pct = (v, lang = getLang()) => (v == null ? tr("commonUnavailable", null, lang).toLowerCase() : `${Math.round(v * 100)}%`);

export function columnsFor(count) {
  if (count <= 3) return Math.max(1, count);
  if (count <= 6) return 3;
  if (count <= 12) return 4;
  if (count <= 20) return 5;
  return 6;
}

// level 0 = hatched (no data); 1..5 = sequential single hue
export function levelOf(value, max) {
  if (value == null) return 0;
  if (!(max > 0) || value <= 0) return 1;
  return Math.min(5, Math.max(1, Math.ceil((value / max) * 5)));
}

export function tileLabel(r, lang = getLang()) {
  const cov = r.coverage == null ? tr("mapTileCoverageUnavailable", null, lang) : tr("mapTileCoveragePct", { pct: pct(r.coverage, lang) }, lang);
  const hc = r.hasBands
    ? tr("mapTileHighCrit", { n: r.hc, unit: tr(r.hc === 1 ? "mapTileItemSingle" : "mapTileItemPlural", null, lang) }, lang)
    : tr("mapTileNoRoleData", null, lang);
  const projCount = tr("mapProjectCount", { n: r.total, unit: tr(r.total === 1 ? "mapProjectSingle" : "mapProjectPlural", null, lang) }, lang);
  const smallNote = r.smallN ? tr("mapTileSmallSampleNote", null, lang) : "";
  return `${r.name}: ${projCount}, ${hc}, ${cov}${smallNote}`;
}
