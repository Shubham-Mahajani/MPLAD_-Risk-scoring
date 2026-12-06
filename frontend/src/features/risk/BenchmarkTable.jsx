import { useMemo, useState } from "react";
import { errorMessage, useApi } from "../../shared/api";
import { invalidate, useFetch } from "../../shared/hooks";
import { Badge, DataTable, Empty, ErrorNote, FormField, Money, Pager, Select, Skeleton, formatDate, useToast } from "../../shared/ui";
import "./queue.css";

const EMPTY = { category: "", unit_of_measure: "", unit_rate: "", district_id: "", specification_key: "", reference_code: "", valid_from: "", valid_to: "", source_label: "", is_synthetic: true };

export default function BenchmarkTable({ canManage, districts }) {
  const api = useApi();
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [form, setForm] = useState(EMPTY);
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);
  const dname = Object.fromEntries((districts || []).map((d) => [d.id, d.name]));

  const res = useFetch("/benchmarks", { page, page_size: 25 });
  const { error } = res;
  const result = useMemo(() => (res.data ? { data: res.data, meta: res.meta } : null), [res.data, res.meta]);
  const load = () => invalidate("/benchmarks");

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true); setFormError(null);
    const body = { ...form, district_id: form.district_id || null, specification_key: form.specification_key || null,
      reference_code: form.reference_code || null, valid_to: form.valid_to || null };
    try {
      await api.post("/benchmarks", body);
      toast.success("Benchmark added");
      setForm(EMPTY); setPage(1); load();
    } catch (err) { setFormError(errorMessage(err)); } finally { setSaving(false); }
  };

  return (
    <div data-testid="benchmark-table-region">
      <p className="notice warn rq-synthetic">Benchmarks are reference values used by the cost-outlier signal. Rows marked SYNTHETIC are illustrative demo data, not an official Schedule of Rates.</p>
      <ErrorNote error={error} />
      {!result && !error && <Skeleton lines={5} />}
      {result && result.data.length === 0 && <Empty title="No benchmarks recorded" testId="benchmarks-empty">Without benchmarks the cost-outlier signal is unavailable (low coverage), not zero risk.</Empty>}
      {result && result.data.length > 0 && (
        <DataTable caption="Benchmark unit rates" compact testId="benchmark-table">
          <thead><tr><th>Category</th><th>Unit</th><th className="right">Unit rate</th><th>Scope</th><th>Valid</th><th>Source</th></tr></thead>
          <tbody>
            {result.data.map((b) => (
              <tr key={b.id}>
                <td>{b.category}{b.specification_key && <div className="mono small muted">{b.specification_key}{b.reference_code ? ` · ${b.reference_code}` : ""}</div>}</td>
                <td>{b.unit_of_measure}</td>
                <td className="right"><Money value={b.unit_rate} /></td>
                <td>{b.district_id ? (dname[b.district_id] || "District") : "All districts"}</td>
                <td className="small">{formatDate(b.valid_from)} – {b.valid_to ? formatDate(b.valid_to) : "open"}</td>
                <td className="small">{b.is_synthetic && <Badge tone="warn">SYNTHETIC</Badge>} <span className="muted">{b.source_label}</span></td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
      {result && <Pager meta={result.meta} onPage={setPage} />}
      {canManage && (
        <form className="rq-form" onSubmit={submit} data-testid="benchmark-form">
          <h3 className="section-title">Add benchmark</h3>
          <div className="form-grid">
            <FormField label="Category" required>{(p) => <input {...p} value={form.category} onChange={set("category")} required maxLength={200} data-testid="bm-category" />}</FormField>
            <FormField label="Unit of measure" required>{(p) => <input {...p} value={form.unit_of_measure} onChange={set("unit_of_measure")} required maxLength={40} data-testid="bm-unit" />}</FormField>
            <FormField label="Unit rate (₹)" required>{(p) => <input {...p} type="number" min="0.01" step="0.01" value={form.unit_rate} onChange={set("unit_rate")} required data-testid="bm-rate" />}</FormField>
            <FormField label="District" hint="Leave empty for all districts">{(p) => <Select {...p} value={form.district_id} onChange={set("district_id")} placeholder="All districts" options={(districts || []).map((d) => ({ value: d.id, label: d.name }))} />}</FormField>
            <FormField label="Specification key">{(p) => <input {...p} value={form.specification_key} onChange={set("specification_key")} maxLength={200} />}</FormField>
            <FormField label="Reference code">{(p) => <input {...p} value={form.reference_code} onChange={set("reference_code")} maxLength={100} />}</FormField>
            <FormField label="Valid from" required>{(p) => <input {...p} type="date" value={form.valid_from} onChange={set("valid_from")} required />}</FormField>
            <FormField label="Valid to">{(p) => <input {...p} type="date" value={form.valid_to} onChange={set("valid_to")} />}</FormField>
            <FormField label="Source label" required className="span-2">{(p) => <input {...p} value={form.source_label} onChange={set("source_label")} required minLength={3} maxLength={300} data-testid="bm-source" />}</FormField>
          </div>
          <label className="check"><input type="checkbox" checked={form.is_synthetic} onChange={set("is_synthetic")} /> Synthetic demo value</label>
          <ErrorNote error={formError} testId="benchmark-form-error" />
          <div className="actions"><button className="btn btn-primary" disabled={saving} data-testid="bm-submit">{saving ? "Saving…" : "Add benchmark"}</button></div>
        </form>
      )}
    </div>
  );
}
