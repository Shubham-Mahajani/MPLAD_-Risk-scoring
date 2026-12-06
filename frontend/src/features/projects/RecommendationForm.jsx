import { useState } from "react";
import { errorMessage, useApi } from "../../shared/api";
import { ErrorNote } from "../../shared/ui";
import { scopeIds as getScope, useMe } from "../../app/MeContext";

const EMPTY = { title: "", description: "", category: "", district_id: "", location_name: "", estimated_amount: "", quantity: "", unit_of_measure: "" };

export default function RecommendationForm({ districts, onDone }) {
  const api = useApi();
  const { me } = useMe();
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const scopeIds = getScope(me);
  const options = districts.filter((d) => scopeIds.has(d.id) || scopeIds.has(d.parent_jurisdiction_id));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const body = Object.fromEntries(Object.entries(form).filter(([, v]) => v !== ""));
    try {
      const r = await api.post("/projects", body);
      setForm(EMPTY);
      onDone(r.data.data);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="panel form-grid" onSubmit={submit} data-testid="recommendation-form">
      <h2 className="panel-title span-2">Recommend a work</h2>
      <label className="field span-2"><span>Title</span><input required value={form.title} onChange={set("title")} data-testid="rec-title-input" /></label>
      <label className="field span-2"><span>Description</span><textarea rows={2} value={form.description} onChange={set("description")} data-testid="rec-description-input" /></label>
      <label className="field"><span>District</span>
        <select required value={form.district_id} onChange={set("district_id")} data-testid="rec-district-select">
          <option value="">Select district</option>
          {options.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </label>
      <label className="field"><span>Category</span><input value={form.category} onChange={set("category")} data-testid="rec-category-input" /></label>
      <label className="field"><span>Estimated amount (INR)</span><input type="number" min="0" step="0.01" value={form.estimated_amount} onChange={set("estimated_amount")} data-testid="rec-amount-input" /></label>
      <label className="field"><span>Location</span><input value={form.location_name} onChange={set("location_name")} data-testid="rec-location-input" /></label>
      <label className="field"><span>Quantity</span><input type="number" min="0" step="any" value={form.quantity} onChange={set("quantity")} data-testid="rec-quantity-input" /></label>
      <label className="field"><span>Unit of measure</span><input value={form.unit_of_measure} onChange={set("unit_of_measure")} data-testid="rec-unit-input" /></label>
      <div className="span-2"><ErrorNote error={error} /></div>
      <div className="span-2 actions">
        <button className="btn btn-primary" disabled={busy} data-testid="rec-submit-btn">{busy ? "Saving…" : "Submit recommendation"}</button>
      </div>
    </form>
  );
}
