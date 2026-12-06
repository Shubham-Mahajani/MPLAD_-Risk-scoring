import { useMemo, useState } from "react";
import { errorMessage, useApi } from "../../shared/api";
import { invalidate, useFetch } from "../../shared/hooks";
import { Badge, DataTable, Empty, ErrorNote, FormField, Pager, Skeleton, useToast } from "../../shared/ui";
import "./queue.css";

const EMPTY = { index_name: "", category: "", period_year: "", period_quarter: "0", index_value: "", source_label: "", is_synthetic: true };

export default function PriceIndexTable({ canManage }) {
  const api = useApi();
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [form, setForm] = useState(EMPTY);
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);

  const res = useFetch("/price-indices", { page, page_size: 25 });
  const { error } = res;
  const result = useMemo(() => (res.data ? { data: res.data, meta: res.meta } : null), [res.data, res.meta]);
  const load = () => invalidate("/price-indices");

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true); setFormError(null);
    try {
      await api.post("/price-indices", { ...form, period_year: Number(form.period_year), period_quarter: Number(form.period_quarter) });
      toast.success("Price index added");
      setForm(EMPTY); setPage(1); load();
    } catch (err) { setFormError(errorMessage(err)); } finally { setSaving(false); }
  };

  return (
    <div data-testid="price-index-region">
      <p className="notice warn rq-synthetic">Price indices adjust older rates to current prices. Rows marked SYNTHETIC are illustrative values, not an official index.</p>
      <ErrorNote error={error} />
      {!result && !error && <Skeleton lines={5} />}
      {result && result.data.length === 0 && <Empty title="No price indices recorded" testId="price-indices-empty">Rate comparisons across years are marked unavailable until an index is added.</Empty>}
      {result && result.data.length > 0 && (
        <DataTable caption="Price indices" compact testId="price-index-table">
          <thead><tr><th>Index</th><th>Category</th><th>Period</th><th className="right">Value</th><th>Source</th></tr></thead>
          <tbody>
            {result.data.map((x) => (
              <tr key={x.id}>
                <td>{x.index_name}</td>
                <td>{x.category || <span className="muted">All categories</span>}</td>
                <td className="small">{x.period_year}{x.period_quarter ? ` Q${x.period_quarter}` : " (annual)"}</td>
                <td className="right num">{Number(x.index_value).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}</td>
                <td className="small">{x.is_synthetic && <Badge tone="warn">SYNTHETIC</Badge>} <span className="muted">{x.source_label}</span></td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
      {result && <Pager meta={result.meta} onPage={setPage} />}
      {canManage && (
        <form className="rq-form" onSubmit={submit} data-testid="price-index-form">
          <h3 className="section-title">Add price index value</h3>
          <div className="form-grid">
            <FormField label="Index name" required>{(p) => <input {...p} value={form.index_name} onChange={set("index_name")} required maxLength={200} data-testid="pi-name" />}</FormField>
            <FormField label="Category" hint="Empty = all categories">{(p) => <input {...p} value={form.category} onChange={set("category")} maxLength={200} />}</FormField>
            <FormField label="Year" required>{(p) => <input {...p} type="number" min="1900" max="2100" value={form.period_year} onChange={set("period_year")} required data-testid="pi-year" />}</FormField>
            <FormField label="Quarter" hint="0 = annual">{(p) => <input {...p} type="number" min="0" max="4" value={form.period_quarter} onChange={set("period_quarter")} />}</FormField>
            <FormField label="Index value" required>{(p) => <input {...p} type="number" min="0.0001" step="0.0001" value={form.index_value} onChange={set("index_value")} required data-testid="pi-value" />}</FormField>
            <FormField label="Source label" required>{(p) => <input {...p} value={form.source_label} onChange={set("source_label")} required minLength={3} maxLength={300} data-testid="pi-source" />}</FormField>
          </div>
          <label className="check"><input type="checkbox" checked={form.is_synthetic} onChange={set("is_synthetic")} /> Synthetic demo value</label>
          <ErrorNote error={formError} testId="price-index-form-error" />
          <div className="actions"><button className="btn btn-primary" disabled={saving} data-testid="pi-submit">{saving ? "Saving…" : "Add index value"}</button></div>
        </form>
      )}
    </div>
  );
}
