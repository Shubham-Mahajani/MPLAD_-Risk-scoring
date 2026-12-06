// Pure helpers for the schematic district map. No geography: tiles are laid out from the district list.
export const METRICS = [
  { id: "priority", label: "Review priority (HIGH+CRITICAL share)", short: "Review priority" },
  { id: "projects", label: "Projects", short: "Projects" },
  { id: "sanctioned", label: "Sanctioned amount", short: "Sanctioned" },
  { id: "coverage", label: "Data coverage", short: "Coverage" },
];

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

export const pct = (v) => (v == null ? "unavailable" : `${Math.round(v * 100)}%`);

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

export function tileLabel(r) {
  const cov = r.coverage == null ? "coverage unavailable" : `coverage ${pct(r.coverage)}`;
  const hc = r.hasBands ? `${r.hc} high or critical review item${r.hc === 1 ? "" : "s"}` : "review priority not available for your role";
  return `${r.name}: ${r.total} project${r.total === 1 ? "" : "s"}, ${hc}, ${cov}${r.smallN ? ", small sample" : ""}`;
}
