import { useMemo, useState } from "react";
import { errorMessage, useApi } from "../../shared/api";
import { invalidate, useFetch } from "../../shared/hooks";
import { useLang } from "../../app/lang";
import { Badge, DataTable, Empty, ErrorNote, FormField, Pager, Skeleton, useToast } from "../../shared/ui";
import "./queue.css";

const EMPTY = { index_name: "", category: "", period_year: "", period_quarter: "0", index_value: "", source_label: "", is_synthetic: true };

export default function PriceIndexTable({ canManage }) {
  const api = useApi();
  const { t } = useLang();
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
      toast.success(t("piAdded"));
      setForm(EMPTY); setPage(1); load();
    } catch (err) { setFormError(errorMessage(err)); } finally { setSaving(false); }
  };

  return (
    <div data-testid="price-index-region">
      <p className="notice warn rq-synthetic">{t("piNotice")}</p>
      <ErrorNote error={error} />
      {!result && !error && <Skeleton lines={5} />}
      {result && result.data.length === 0 && <Empty title={t("piEmptyTitle")} testId="price-indices-empty">{t("piEmptyBody")}</Empty>}
      {result && result.data.length > 0 && (
        <DataTable caption={t("piCaption")} compact testId="price-index-table">
          <thead><tr><th>{t("piColIndex")}</th><th>{t("projColCategory")}</th><th>{t("piColPeriod")}</th><th className="right">{t("piColValue")}</th><th>{t("bmColSource")}</th></tr></thead>
          <tbody>
            {result.data.map((x) => (
              <tr key={x.id}>
                <td>{x.index_name}</td>
                <td>{x.category || <span className="muted">{t("piAllCategories")}</span>}</td>
                <td className="small">{x.period_year}{x.period_quarter ? ` Q${x.period_quarter}` : t("piAnnual")}</td>
                <td className="right num">{Number(x.index_value).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}</td>
                <td className="small">{x.is_synthetic && <Badge tone="warn">{t("bmSyntheticBadge")}</Badge>} <span className="muted">{x.source_label}</span></td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
      {result && <Pager meta={result.meta} onPage={setPage} />}
      {canManage && (
        <form className="rq-form" onSubmit={submit} data-testid="price-index-form">
          <h3 className="section-title">{t("piAddTitle")}</h3>
          <div className="form-grid">
            <FormField label={t("piIndexName")} required>{(p) => <input {...p} value={form.index_name} onChange={set("index_name")} required maxLength={200} data-testid="pi-name" />}</FormField>
            <FormField label={t("recCategory")} hint={t("piCategoryHint")}>{(p) => <input {...p} value={form.category} onChange={set("category")} maxLength={200} />}</FormField>
            <FormField label={t("piYear")} required>{(p) => <input {...p} type="number" min="1900" max="2100" value={form.period_year} onChange={set("period_year")} required data-testid="pi-year" />}</FormField>
            <FormField label={t("piQuarter")} hint={t("piQuarterHint")}>{(p) => <input {...p} type="number" min="0" max="4" value={form.period_quarter} onChange={set("period_quarter")} />}</FormField>
            <FormField label={t("piValue")} required>{(p) => <input {...p} type="number" min="0.0001" step="0.0001" value={form.index_value} onChange={set("index_value")} required data-testid="pi-value" />}</FormField>
            <FormField label={t("bmSourceLabel")} required>{(p) => <input {...p} value={form.source_label} onChange={set("source_label")} required minLength={3} maxLength={300} data-testid="pi-source" />}</FormField>
          </div>
          <label className="check"><input type="checkbox" checked={form.is_synthetic} onChange={set("is_synthetic")} /> {t("bmSynthCheck")}</label>
          <ErrorNote error={formError} testId="price-index-form-error" />
          <div className="actions"><button className="btn btn-primary" disabled={saving} data-testid="pi-submit">{saving ? t("recSaving") : t("piSubmit")}</button></div>
        </form>
      )}
    </div>
  );
}
