import { useEffect, useState } from "react";
import { errorMessage, useApi } from "../../shared/api";
import { ErrorNote } from "../../shared/ui";

export default function AssignAgencyForm({ project, onDone }) {
  const api = useApi();
  const [agencies, setAgencies] = useState([]);
  const [form, setForm] = useState({ implementing_agency_id: "", reason: "", effective_from: "" });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get("/agencies", { params: { district_id: project.district_id } }).then((r) => setAgencies(r.data.data.filter((a) => a.is_active)));
  }, [api, project.district_id]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { implementing_agency_id: form.implementing_agency_id, reason: form.reason };
      if (form.effective_from) body.effective_from = form.effective_from;
      await api.post(`/projects/${project.id}/assignments`, body);
      setForm({ implementing_agency_id: "", reason: "", effective_from: "" });
      setError(null);
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="panel form-grid" onSubmit={submit} data-testid="assign-agency-form">
      <h2 className="panel-title span-2">Designate implementing agency</h2>
      <label className="field"><span>Agency</span>
        <select required value={form.implementing_agency_id} onChange={set("implementing_agency_id")} data-testid="assign-agency-select">
          <option value="">Select agency</option>
          {agencies.map((a) => (
            <option key={a.id} value={a.id} disabled={a.id === project.implementing_agency_id}>{a.name}</option>
          ))}
        </select>
      </label>
      <label className="field"><span>Effective from</span><input type="date" value={form.effective_from} onChange={set("effective_from")} data-testid="assign-effective-input" /></label>
      <label className="field span-2"><span>Reason (recorded in the audit trail)</span>
        <textarea required minLength={3} rows={2} value={form.reason} onChange={set("reason")} data-testid="assign-reason-input" />
      </label>
      <div className="span-2"><ErrorNote error={error} testId="assign-error" /></div>
      <div className="span-2 actions">
        <button className="btn btn-primary" disabled={busy} data-testid="assign-submit-btn">{busy ? "Assigning…" : "Assign agency"}</button>
      </div>
    </form>
  );
}
