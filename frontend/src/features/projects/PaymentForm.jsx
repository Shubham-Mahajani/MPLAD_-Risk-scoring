import { useMemo, useState } from "react";
import { errorMessage, useApi } from "../../shared/api";
import { Card, ErrorNote, FormField, Select, useToast } from "../../shared/ui";
import { useCan } from "../../app/MeContext";
import { useLang } from "../../app/lang";
import { labelProjectStatus } from "../../shared/constants";
import "./lifecycle.css";

// Mirrors backend PAYABLE_STATUSES: the project must have been sanctioned.
const PAYABLE = ["SANCTIONED", "AGENCY_ASSIGNED", "IN_PROGRESS", "COMPLETION_REPORTED", "UNDER_VERIFICATION", "COMPLETED", "ON_HOLD"];
const MAX_AMOUNT = 9999999999999.99;
const FIELD_MAP = { amount: "amount", payment_date: "date", contractor_id: "contractor", invoice_reference: "invoice", payment_stage: "stage", description: "description" };
const EMPTY = { amount: "", date: "", stage: "", invoice: "", contractor: "", description: "" };

export default function PaymentForm({ project, onChanged }) {
  const api = useApi();
  const can = useCan();
  const { lang, t } = useLang();
  const toast = useToast();
  const [form, setForm] = useState(EMPTY);
  const [local, setLocal] = useState({});
  const [server, setServer] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  // No contractors endpoint exists; the server only accepts an existing contractor_id, so offer the
  // contractors already seen on this project's payments.
  const contractors = useMemo(() => {
    const seen = new Map();
    (project?.payments || []).forEach((p) => { if (p.contractor?.id) seen.set(p.contractor.id, p.contractor.name || p.contractor.source_contractor_id || p.contractor.id); });
    return [...seen].map(([value, label]) => ({ value, label }));
  }, [project]);

  if (!project || project.record_status !== "ACTIVE" || !can("project.record_payment")) return null;
  const payable = PAYABLE.includes(project.project_status);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const err = (k) => local[k] || server[k];

  const submit = async (e) => {
    e.preventDefault();
    const le = {};
    const raw = form.amount.trim();
    const n = Number(raw);
    if (raw === "" || !Number.isFinite(n) || n < 0) le.amount = t("payErrAmountNonNeg");
    else if (n > MAX_AMOUNT) le.amount = t("lcErrAmountTooLarge");
    else if (!/^\d+(\.\d{1,2})?$/.test(raw)) le.amount = t("lcErrAmountDigits");
    if (!form.date) le.date = t("payErrDate");
    if (form.stage.length > 100) le.stage = t("payErrStageLen");
    if (form.invoice.length > 200) le.invoice = t("payErrInvoiceLen");
    if (form.description.length > 5000) le.description = t("payErrDescLen");
    setLocal(le); setServer({}); setError(null);
    if (Object.keys(le).length) return;
    const body = { amount: raw, payment_date: form.date };
    if (form.stage.trim()) body.payment_stage = form.stage.trim();
    if (form.invoice.trim()) body.invoice_reference = form.invoice.trim();
    if (form.contractor) body.contractor_id = form.contractor;
    if (form.description.trim()) body.description = form.description.trim();
    setBusy(true);
    try {
      await api.post(`/projects/${project.id}/payments`, body);
      toast.success(t("payOk"));
      setForm(EMPTY);
      if (onChanged) onChanged();
    } catch (ex) {
      const m = errorMessage(ex);
      const fe = {};
      (m.details || []).forEach((d) => {
        const raw2 = Array.isArray(d.loc) ? d.loc[d.loc.length - 1] : String(d.field || "").split(".").pop();
        const key = FIELD_MAP[raw2];
        if (key) fe[key] = d.message || d.msg || m.message;
      });
      setServer(fe);
      setError(m.code === "VALIDATION_ERROR" && Object.keys(fe).length ? null : m);
    } finally { setBusy(false); }
  };

  return (
    <Card title={t("payCardTitle")} subtitle={t("payCardSub")} testId="payment-form-card">
      {!payable ? (
        <p className="notice warn" data-testid="payment-not-payable">
          {t("payNotPayable", { status: labelProjectStatus(project.project_status, lang) })}
        </p>
      ) : (
        <form className="lc-block" onSubmit={submit} noValidate data-testid="payment-form">
          <div className="lc-grid">
            <FormField label={t("payAmountLabel")} required error={err("amount")} hint={t("payAmountHint")}>
              {(p) => (
                <span className="lc-money"><span aria-hidden="true">₹</span>
                  <input {...p} inputMode="decimal" value={form.amount} onChange={set("amount")} data-testid="payment-amount-input" />
                </span>
              )}
            </FormField>
            <FormField label={t("payDateLabel")} required error={err("date")}>
              {(p) => <input {...p} type="date" value={form.date} onChange={set("date")} data-testid="payment-date-input" />}
            </FormField>
            <FormField label={t("payStageLabel")} error={err("stage")} hint={t("payStageHint")}>
              {(p) => <input {...p} maxLength={100} value={form.stage} onChange={set("stage")} data-testid="payment-stage-input" />}
            </FormField>
            <FormField label={t("payInvoiceLabel")} error={err("invoice")} hint={t("payOptional")}>
              {(p) => <input {...p} maxLength={200} value={form.invoice} onChange={set("invoice")} data-testid="payment-invoice-input" />}
            </FormField>
            <FormField label={t("payContractorLabel")} error={err("contractor")}
              hint={contractors.length ? t("payContractorHintYes") : t("payContractorHintNo")} className="lc-wide">
              {(p) => <Select {...p} value={form.contractor} onChange={set("contractor")} placeholder={t("payContractorPlaceholder")} options={contractors} disabled={!contractors.length} data-testid="payment-contractor-select" />}
            </FormField>
            <FormField label={t("recDescription")} error={err("description")} className="lc-wide" hint={t("payOptional")}>
              {(p) => <textarea {...p} rows={2} maxLength={5000} value={form.description} onChange={set("description")} data-testid="payment-description-input" />}
            </FormField>
          </div>
          <ErrorNote error={error} testId="payment-error" />
          <div className="lc-actions">
            <button className="btn btn-primary" disabled={busy} data-testid="payment-submit-btn">{busy ? t("payRecording") : t("payCardTitle")}</button>
          </div>
        </form>
      )}
    </Card>
  );
}
