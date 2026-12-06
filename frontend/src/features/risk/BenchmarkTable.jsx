import { useMemo, useState } from "react";
import { errorMessage, useApi } from "../../shared/api";
import { invalidate, useFetch } from "../../shared/hooks";
import { useLang } from "../../app/lang";
import { Badge, DataTable, Empty, ErrorNote, FormField, Money, Pager, Select, Skeleton, formatDate, useToast } from "../../shared/ui";
import "./queue.css";

const EMPTY = { category: "", unit_of_measure: "", unit_rate: "", district_id: "", specification_key: "", reference_code: "", valid_from: "", valid_to: "", source_label: "", is_synthetic: true };

export default function BenchmarkTable({ canManage, districts }) {
  const api = useApi();
  const { t } = useLang();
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
      toast.success(t("bmAdded"));
      setForm(EMPTY); setPage(1); load();
    } catch (err) { setFormError(errorMessage(err)); } finally { setSaving(false); }
  };

  return (
    <div data-testid="benchmark-table-region">
      <p className="notice warn rq-synthetic">{t("bmNotice")}</p>
      <ErrorNote error={error} />
      {!result && !error && <Skeleton lines={5} />}
      {result && result.data.length === 0 && <Empty title={t("bmEmptyTitle")} testId="benchmarks-empty">{t("bmEmptyBody")}</Empty>}
      {result && result.data.length > 0 && (
        <DataTable caption={t("bmCaption")} compact testId="benchmark-table">
          <thead><tr><th>{t("projColCategory")}</th><th>{t("bmColUnit")}</th><th className="right">{t("bmColRate")}</th><th>{t("bmColScope")}</th><th>{t("bmColValid")}</th><th>{t("bmColSource")}</th></tr></thead>
          <tbody>
            {result.data.map((b) => (
              <tr key={b.id}>
                <td>{b.category}{b.specification_key && <div className="mono small muted">{b.specification_key}{b.reference_code ? ` · ${b.reference_code}` : ""}</div>}</td>
                <td>{b.unit_of_measure}</td>
                <td className="right"><Money value={b.unit_rate} /></td>
                <td>{b.district_id ? (dname[b.district_id] || t("projColDistrict")) : t("bmAllDistricts")}</td>
                <td className="small">{formatDate(b.valid_from)} – {b.valid_to ? formatDate(b.valid_to) : t("bmOpen")}</td>
                <td className="small">{b.is_synthetic && <Badge tone="warn">{t("bmSyntheticBadge")}</Badge>} <span className="muted">{b.source_label}</span></td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
      {result && <Pager meta={result.meta} onPage={setPage} />}
      {canManage && (
        <form className="rq-form" onSubmit={submit} data-testid="benchmark-form">
          <h3 className="section-title">{t("bmAddTitle")}</h3>
          <div className="form-grid">
            <FormField label={t("recCategory")} required>{(p) => <input {...p} value={form.category} onChange={set("category")} required maxLength={200} data-testid="bm-category" />}</FormField>
            <FormField label={t("recUnit")} required>{(p) => <input {...p} value={form.unit_of_measure} onChange={set("unit_of_measure")} required maxLength={40} data-testid="bm-unit" />}</FormField>
            <FormField label={t("bmRateLabel")} required>{(p) => <input {...p} type="number" min="0.01" step="0.01" value={form.unit_rate} onChange={set("unit_rate")} required data-testid="bm-rate" />}</FormField>
            <FormField label={t("recDistrict")} hint={t("bmDistrictHint")}>{(p) => <Select {...p} value={form.district_id} onChange={set("district_id")} placeholder={t("bmAllDistricts")} options={(districts || []).map((d) => ({ value: d.id, label: d.name }))} />}</FormField>
            <FormField label={t("bmSpecKey")}>{(p) => <input {...p} value={form.specification_key} onChange={set("specification_key")} maxLength={200} />}</FormField>
            <FormField label={t("bmRefCode")}>{(p) => <input {...p} value={form.reference_code} onChange={set("reference_code")} maxLength={100} />}</FormField>
            <FormField label={t("bmValidFrom")} required>{(p) => <input {...p} type="date" value={form.valid_from} onChange={set("valid_from")} required />}</FormField>
            <FormField label={t("bmValidTo")}>{(p) => <input {...p} type="date" value={form.valid_to} onChange={set("valid_to")} />}</FormField>
            <FormField label={t("bmSourceLabel")} required className="span-2">{(p) => <input {...p} value={form.source_label} onChange={set("source_label")} required minLength={3} maxLength={300} data-testid="bm-source" />}</FormField>
          </div>
          <label className="check"><input type="checkbox" checked={form.is_synthetic} onChange={set("is_synthetic")} /> {t("bmSynthCheck")}</label>
          <ErrorNote error={formError} testId="benchmark-form-error" />
          <div className="actions"><button className="btn btn-primary" disabled={saving} data-testid="bm-submit">{saving ? t("recSaving") : t("bmAddTitle")}</button></div>
        </form>
      )}
    </div>
  );
}
