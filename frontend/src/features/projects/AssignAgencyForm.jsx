import { useMemo, useState } from "react";
import { errorMessage, useApi } from "../../shared/api";
import { useFetch } from "../../shared/hooks";
import { useLang } from "../../app/lang";
import { Card, ErrorNote, FormField, Skeleton, useToast, Select } from "../../shared/ui";
import "./projects.css";

export default function AssignAgencyForm({ project, onDone }) {
  const api = useApi();
  const { t } = useLang();
  const toast = useToast();
  const [form, setForm] = useState({ implementing_agency_id: "", reason: "", effective_from: "" });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const ag = useFetch("/agencies", { district_id: project.district_id });
  const agencies = useMemo(() => (ag.data ? ag.data.filter((a) => a.is_active) : ag.error ? [] : null), [ag.data, ag.error]);
  const loadError = ag.error;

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
      toast.success(t("asgOk"));
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const noAgencies = agencies && agencies.length === 0 && !loadError;
  return (
    <Card title={t("asgTitle")} subtitle={t("asgSub")} testId="assign-agency-form">
      {!agencies && <Skeleton lines={3} />}
      <ErrorNote error={loadError} testId="assign-agencies-error" />
      {noAgencies && (
        <div className="proj-assign-empty" data-testid="assign-no-agencies">
          {t("asgNone")}
        </div>
      )}
      {agencies && agencies.length > 0 && (
        <form className="proj-rec-form" onSubmit={submit}>
          <FormField label={t("projColAgencyShort")} required>
            {(p) => (
              <Select {...p} required value={form.implementing_agency_id} onChange={set("implementing_agency_id")} data-testid="assign-agency-select">
                <option value="">{t("asgSelect")}</option>
                {agencies.map((a) => (
                  <option key={a.id} value={a.id} disabled={a.id === project.implementing_agency_id}>
                    {a.name}{a.id === project.implementing_agency_id ? t("asgCurrentTag") : ""}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
          <FormField label={t("asgEffectiveFrom")}>
            {(p) => <input {...p} type="date" value={form.effective_from} onChange={set("effective_from")} data-testid="assign-effective-input" />}
          </FormField>
          <FormField label={t("asgReasonLabel")} required className="span-2">
            {(p) => <textarea {...p} required minLength={3} rows={2} value={form.reason} onChange={set("reason")} data-testid="assign-reason-input" />}
          </FormField>
          <div className="span-2"><ErrorNote error={error} testId="assign-error" /></div>
          <div className="span-2 actions">
            <button className="btn btn-primary" disabled={busy} data-testid="assign-submit-btn">{busy ? t("asgAssigning") : t("asgSubmit")}</button>
          </div>
        </form>
      )}
    </Card>
  );
}
