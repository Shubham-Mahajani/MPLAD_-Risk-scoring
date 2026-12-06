import { useId, useState } from "react";
import { errorMessage, useApi } from "../../shared/api";
import { ErrorNote, FormErrorSummary, FormField, Select } from "../../shared/ui";
import { scopeIds as getScope, useMe } from "../../app/MeContext";
import { useLang } from "../../app/lang";
import "./projects.css";

const EMPTY = { title: "", description: "", category: "", district_id: "", location_name: "", estimated_amount: "", quantity: "", unit_of_measure: "" };

export default function RecommendationForm({ districts, onDone }) {
  const api = useApi();
  const { me } = useMe();
  const { t } = useLang();
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState([]);
  const uid = useId();
  const titleId = `${uid}-title`;
  const districtId = `${uid}-district`;
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const scopeIds = getScope(me);
  const options = districts.filter((d) => scopeIds.has(d.id) || scopeIds.has(d.parent_jurisdiction_id));

  const submit = async (e) => {
    e.preventDefault();
    const miss = [];
    if (!form.title.trim()) miss.push({ id: titleId, message: t("recTitle") });
    if (!form.district_id) miss.push({ id: districtId, message: t("recSelectDistrict") });
    setMissing(miss);
    if (miss.length) return;
    setBusy(true);
    const body = Object.fromEntries(Object.entries(form).filter(([, v]) => v !== ""));
    try {
      const r = await api.post("/projects", body);
      setForm(EMPTY);
      setError(null);
      onDone(r.data.data);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="proj-rec-form" onSubmit={submit} noValidate data-testid="recommendation-form">
      {missing.length > 0 && <div className="span-2"><FormErrorSummary errors={missing} testId="rec-error-summary" /></div>}
      <FormField label={t("recTitle")} required htmlFor={titleId} className="span-2">
        {(p) => <input {...p} aria-invalid={missing.some((m) => m.id === titleId) ? "true" : undefined} data-autofocus value={form.title} onChange={set("title")} data-testid="rec-title-input" />}
      </FormField>
      <FormField label={t("recDescription")} className="span-2">
        {(p) => <textarea {...p} rows={2} value={form.description} onChange={set("description")} data-testid="rec-description-input" />}
      </FormField>
      <FormField label={t("recDistrict")} required htmlFor={districtId}>
        {(p) => (
          <Select {...p} aria-invalid={missing.some((m) => m.id === districtId) ? "true" : undefined} value={form.district_id} onChange={set("district_id")} data-testid="rec-district-select">
            <option value="">{t("recSelectDistrict")}</option>
            {options.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        )}
      </FormField>
      <FormField label={t("recCategory")}>{(p) => <input {...p} value={form.category} onChange={set("category")} data-testid="rec-category-input" />}</FormField>
      <FormField label={t("recEstAmount")}>{(p) => <input {...p} type="number" min="0" step="0.01" value={form.estimated_amount} onChange={set("estimated_amount")} data-testid="rec-amount-input" />}</FormField>
      <FormField label={t("recLocation")}>{(p) => <input {...p} value={form.location_name} onChange={set("location_name")} data-testid="rec-location-input" />}</FormField>
      <FormField label={t("recQuantity")}>{(p) => <input {...p} type="number" min="0" step="any" value={form.quantity} onChange={set("quantity")} data-testid="rec-quantity-input" />}</FormField>
      <FormField label={t("recUnit")}>{(p) => <input {...p} value={form.unit_of_measure} onChange={set("unit_of_measure")} data-testid="rec-unit-input" />}</FormField>
      <div className="span-2"><ErrorNote error={error} /></div>
      <div className="span-2 actions">
        <button className="btn btn-primary" disabled={busy} data-testid="rec-submit-btn">{busy ? t("recSaving") : t("recSubmit")}</button>
      </div>
    </form>
  );
}
