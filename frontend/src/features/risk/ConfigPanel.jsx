import { useState } from "react";
import { errorMessage, useApi } from "../../shared/api";
import { invalidate, useFetch } from "../../shared/hooks";
import { Badge, Drawer, ErrorNote, FormField, Hint, ProgressBar, Skeleton, Tabs, formatDateTime, humanize, useToast } from "../../shared/ui";
import { useCan } from "../../app/MeContext";
import BenchmarkTable from "./BenchmarkTable";
import PriceIndexTable from "./PriceIndexTable";
import "./queue.css";

export const DETECTORS = [
  ["COST_OUTLIER", "Cost outlier"], ["PAYMENT_PROGRESS_GAP", "Payment vs physical progress"],
  ["DUPLICATE_SCOPE", "Duplicate scope"], ["CONTRACTOR_CONCENTRATION", "Contractor concentration"],
];
const BAND_NAMES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];

// weights may be stored as fractions (sum 1) or percentages (sum 100); show percentages
const asPercent = (w) => {
  const sum = Object.values(w || {}).reduce((a, b) => a + Number(b), 0);
  const k = sum > 0 && sum <= 1.0001 ? 100 : 1;
  return Object.fromEntries(Object.entries(w || {}).map(([key, v]) => [key, Number(v) * k]));
};

function NewVersionForm({ active, onCreated }) {
  const api = useApi();
  const toast = useToast();
  const base = active ? asPercent(active.weights) : {};
  const [version, setVersion] = useState("");
  const [weights, setWeights] = useState(Object.fromEntries(DETECTORS.map(([k]) => [k, String(base[k] ?? 25)])));
  const [minCov, setMinCov] = useState(String(active?.min_coverage ?? 0.5));
  const [bands, setBands] = useState(BAND_NAMES.map((b) => {
    const cur = (active?.bands || []).find((x) => x.band === b);
    return { band: b, min: String(cur?.min ?? ""), max: String(cur?.max ?? "") };
  }));
  const [notes, setNotes] = useState("");
  const [activate, setActivate] = useState(false);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const sum = DETECTORS.reduce((a, [k]) => a + (Number(weights[k]) || 0), 0);
  const sumOk = Math.abs(sum - 100) < 1e-6;
  const setBand = (i, f, v) => setBands((bs) => bs.map((b, j) => (j === i ? { ...b, [f]: v } : b)));

  const submit = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true); setError(null);
    try {
      await api.post("/risk-configs", {
        version: version.trim(),
        weights: Object.fromEntries(DETECTORS.map(([k]) => [k, Number(weights[k])])),
        parameters: {},
        bands: bands.map((b) => ({ band: b.band, min: Number(b.min), max: Number(b.max) })),
        min_coverage: Number(minCov), notes: notes || null, activate,
      });
      toast.success(activate ? "New scoring version created and activated" : "New scoring version created");
      onCreated();
    } catch (err) { setError(errorMessage(err)); setSaving(false); }
  };

  return (
    <form className="rq-form" onSubmit={submit} data-testid="config-form">
      <h3 className="section-title">New version</h3>
      <Hint>Creates a new immutable version. Existing assessments keep the version they were scored with. Bands are demo thresholds, not official policy.</Hint>
      <FormField label="Version label" required>{(p) => <input {...p} value={version} onChange={(e) => setVersion(e.target.value)} required maxLength={40} data-testid="cfg-version" />}</FormField>
      <fieldset className="field">
        <legend className="field-label">Weights (0–100, must total 100)</legend>
        <div className="form-grid">
          {DETECTORS.map(([k, label]) => (
            <FormField key={k} label={label}>{(p) => <input {...p} type="number" min="0" max="100" step="any" value={weights[k]} onChange={(e) => setWeights((w) => ({ ...w, [k]: e.target.value }))} data-testid={`cfg-w-${k}`} />}</FormField>
          ))}
        </div>
        <p className={`rq-sum ${sumOk ? "good" : "bad"}`} aria-live="polite" data-testid="cfg-weight-sum">Total: {sum.toLocaleString("en-IN", { maximumFractionDigits: 2 })} {sumOk ? "— OK" : "— must equal 100"}</p>
      </fieldset>
      <FormField label="Minimum coverage (0–1)" hint="Below this share of available signals, a project is shown as partial / insufficient data." required>
        {(p) => <input {...p} type="number" min="0" max="1" step="0.01" value={minCov} onChange={(e) => setMinCov(e.target.value)} required data-testid="cfg-min-coverage" />}
      </FormField>
      <fieldset className="field">
        <legend className="field-label">Bands (score range 0–100)</legend>
        {bands.map((b, i) => (
          <div className="rq-band-row" key={b.band}>
            <strong>{humanize(b.band)}</strong>
            <FormField label="Min">{(p) => <input {...p} type="number" min="0" max="100" step="any" value={b.min} onChange={(e) => setBand(i, "min", e.target.value)} required />}</FormField>
            <FormField label="Max">{(p) => <input {...p} type="number" min="0" max="100" step="any" value={b.max} onChange={(e) => setBand(i, "max", e.target.value)} required />}</FormField>
          </div>
        ))}
      </fieldset>
      <FormField label="Notes">{(p) => <textarea {...p} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />}</FormField>
      <label className="check"><input type="checkbox" checked={activate} onChange={(e) => setActivate(e.target.checked)} data-testid="cfg-activate" /> Activate immediately (used by the next analysis run)</label>
      <ErrorNote error={error} testId="config-form-error" />
      <div className="actions"><button className="btn btn-primary" disabled={saving || !sumOk} data-testid="cfg-submit">{saving ? "Saving…" : "Create version"}</button></div>
    </form>
  );
}

function ConfigView({ canManage }) {
  const [formKey, setFormKey] = useState(0);
  const { data: items, error } = useFetch("/risk-configs");
  const load = () => invalidate("/risk-configs");

  if (error) return <ErrorNote error={error} />;
  if (!items) return <Skeleton lines={6} />;
  const active = items.find((c) => c.is_active);
  const w = active ? asPercent(active.weights) : {};
  return (
    <div data-testid="config-view">
      {active ? (
        <section aria-label="Active scoring configuration" data-testid="active-config">
          <p><strong>Active version {active.version}</strong> <Badge tone="ok">Active</Badge> <span className="muted small">created {formatDateTime(active.created_at)}</span></p>
          <div className="rq-weights">
            {DETECTORS.map(([k, label]) => (
              <div className="rq-weight-row" key={k}><span>{label}</span><ProgressBar value={w[k] ?? 0} max={100} label={`${label} weight`} /></div>
            ))}
          </div>
          <p className="small">Minimum coverage: <strong>{Math.round(active.min_coverage * 100)}%</strong>. Projects with less coverage get a partial score only and are not banded.</p>
          <p className="small">Bands:{" "}
            {(active.bands || []).map((b) => <Badge key={b.band} tone="neutral">{humanize(b.band)} {b.min}–{b.max}</Badge>)}
          </p>
          {active.notes && <p className="small muted">{active.notes}</p>}
        </section>
      ) : <p className="notice warn">No scoring configuration is active. Analysis cannot run until one is activated.</p>}
      <div className="rq-history">
        <h3 className="section-title">Version history</h3>
        <ul className="small" data-testid="config-history">
          {items.map((c) => (
            <li key={c.id}><strong>{c.version}</strong> {c.is_active && <Badge tone="ok">Active</Badge>} <span className="muted">· {formatDateTime(c.created_at)} · min coverage {Math.round(c.min_coverage * 100)}%</span></li>
          ))}
        </ul>
      </div>
      {canManage ? <NewVersionForm key={formKey} active={active} onCreated={() => { load(); setFormKey((k) => k + 1); }} />
        : <Hint>Scoring configuration is read-only for your role.</Hint>}
    </div>
  );
}

export default function ConfigPanel({ open, onClose, districts }) {
  const can = useCan();
  const [tab, setTab] = useState("config");
  const canManage = can("risk.manage_config");
  if (!can("risk.view_config")) return null;
  return (
    <Drawer open={open} onClose={onClose} title="Scoring configuration and benchmarks" size="lg" testId="config-panel">
      <p className="notice warn rq-synthetic" data-testid="config-synthetic-note"><strong>SYNTHETIC DATA.</strong> Weights, bands, benchmarks and indices are demo values for review prioritisation, not official thresholds.</p>
      <Tabs label="Configuration sections" value={tab} onChange={setTab} tabs={[
        { id: "config", label: "Scoring config", testId: "tab-config" },
        { id: "benchmarks", label: "Benchmarks", testId: "tab-benchmarks" },
        { id: "indices", label: "Price indices", testId: "tab-indices" },
      ]} />
      <div role="tabpanel" style={{ marginTop: "var(--sp-4)" }}>
        {tab === "config" && <ConfigView canManage={canManage} />}
        {tab === "benchmarks" && <BenchmarkTable canManage={canManage} districts={districts} />}
        {tab === "indices" && <PriceIndexTable canManage={canManage} />}
      </div>
    </Drawer>
  );
}
