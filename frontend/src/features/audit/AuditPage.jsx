import { Fragment, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronRight, ShieldCheck } from "lucide-react";
import { invalidate, useDebounced, useFetch, useUrlFilters } from "../../shared/hooks";
import { Card, DataTable, Empty, ErrorNote, FilterBar, PageHeader, Pager, Select, Skeleton, TopProgress, formatDateTime, humanize } from "../../shared/ui";
import { auditActionLabel, auditActionOptions, labelRole } from "../../shared/constants";
import { errorMessage, useApi } from "../../shared/api";
import { useCan, useMe } from "../../app/MeContext";
import { useLang } from "../../app/lang";
import "./audit.css";

const ENTITY_LINKS = {
  project: (id) => `/projects/${id}`,
  ingestion_batch: (id) => `/ingestion/${id}`,
  investigation: (id) => `/investigations/${id}`,
};

const ENTITY_HI = {
  project: "परियोजना",
  risk_assessment: "जोखिम मूल्यांकन",
  ingestion_batch: "आयात बैच",
  scoring_config: "स्कोरिंग कॉन्फ़िगरेशन",
  user: "उपयोगकर्ता",
  benchmark: "बेंचमार्क",
  price_index: "मूल्य सूचकांक",
  investigation: "जाँच",
  evidence: "साक्ष्य",
};

function EntityCell({ type, id, lang }) {
  const href = id && ENTITY_LINKS[type]?.(id);
  const typeLabel = lang === "hi" ? (ENTITY_HI[String(type || "").toLowerCase()] || humanize(type || "")) : humanize(type || "");
  return (
    <span className="cell-text-2" title={id || undefined}>
      <span className="small">{typeLabel}</span>{" "}
      {id && (href
        ? <Link className="mono small" to={href} onClick={(e) => e.stopPropagation()}>{id}</Link>
        : <span className="mono small muted">{id}</span>)}
    </span>
  );
}

function VerifyChain() {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [err, setErr] = useState(null);
  const run = async () => {
    setBusy(true); setErr(null);
    try { setRes((await api.get("/audit-events/verify")).data.data); invalidate("/audit-events"); } catch (e) { setRes(null); setErr(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <div className="audit-verify" data-testid="audit-verify" style={{ margin: "0 0 12px" }}>
      <button type="button" className="btn btn-ghost" onClick={run} disabled={busy} data-testid="audit-verify-btn"><ShieldCheck size={14} aria-hidden="true" /> {busy ? "Verifying…" : "Verify audit chain"}</button>
      <div aria-live="polite">
        {res && (res.valid
          ? <p className="notice ok" data-testid="audit-verify-ok">Chain intact: {res.checked_events} events checked across all districts, no break found. Verified {formatDateTime(res.verified_at)}. {res.note}</p>
          : <p className="error-note" data-testid="audit-verify-broken">Chain broken: first mismatch at event {res.first_broken_event_id}{res.first_broken_sequence != null ? ` (sequence ${res.first_broken_sequence})` : ""}{res.first_broken_at ? `, ${formatDateTime(res.first_broken_at)}` : ""}. {res.checked_events} events checked. Requires verification by an administrator. {res.note}</p>)}
        {err && <ErrorNote error={err} testId="audit-verify-error" />}
      </div>
    </div>
  );
}

export default function AuditPage() {
  const can = useCan();
  const { me } = useMe() || {};
  const { lang, t } = useLang();
  const [f, setF] = useUrlFilters({ action: "", page: 1 });
  const { action, page } = f;
  const [search, setSearch] = useState("");
  const dSearch = useDebounced(search, 300);
  const [open, setOpen] = useState(null);
  const q = useFetch("/audit-events", { page, page_size: 25, action });
  const error = q.error;
  const result = useMemo(() => (q.data ? { data: q.data, meta: q.meta } : null), [q.data, q.meta]);
  const options = useMemo(() => auditActionOptions(lang), [lang]);

  const rows = useMemo(() => {
    const qs = dSearch.trim().toLowerCase();
    if (!result) return [];
    if (!qs) return result.data;
    return result.data.filter((e) => [e.actor_email, e.actor_user_id, e.entity_type, e.entity_id, e.action, auditActionLabel(e.action, lang)].some((v) => (v || "").toLowerCase().includes(qs)));
  }, [result, dSearch, lang]);

  const scopeNote = me?.role === "PLATFORM_ADMIN" ? t("audScopeAdmin") : t("audScopeUser");

  return (
    <div className="page" data-testid="audit-page">
      <PageHeader kicker={t("audKicker")} title={t("audit")} />
      <p className="muted small audit-note" data-testid="audit-scope-note"><ShieldCheck size={15} aria-hidden="true" />
        <span>{t("audIntegrityNote")} {scopeNote}{me?.role ? t("audSignedInAs", { role: labelRole(me.role, lang) }) : ""}</span></p>
      {can("audit.verify") && <VerifyChain />}
      <FilterBar testId="audit-filters">
        <label className="field"><span className="field-label">{t("audActionLabel")}</span>
          <Select value={action} onChange={(e) => { setF({ action: e.target.value }); setOpen(null); }} data-testid="audit-action-filter"
            options={options} placeholder={t("audAllActions")} />
        </label>
        <label className="field grow"><span className="field-label">{t("audSearchPage")}</span>
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("audSearchPlaceholder")} data-testid="audit-search" />
        </label>
      </FilterBar>
      <ErrorNote error={error} />
      <TopProgress active={q.isValidating && !!result} />
      {!result && !error && <Skeleton lines={6} height={40} />}
      {result && result.data.length === 0 && <Empty title={t("audEmptyTitle")}>{t("audEmptyBody")}</Empty>}
      {result && result.data.length > 0 && rows.length === 0 && <Empty title={t("audNoMatchTitle")} testId="audit-no-match">{t("audNoMatchBody")}</Empty>}
      {rows.length > 0 && (
        <Card flush>
          <DataTable compact responsive="scroll" caption={t("audTableCaption")} testId="audit-table-wrap" columns={[{ width: 44 }, { nowrap: true, align: "right", min: 48 }, { min: 100 }, { min: 130 }, { min: 195 }, { min: 110 }, { nowrap: true, min: 140 }]}>
            <thead><tr><th><span className="sr-only">{t("audExpandSr")}</span></th><th className="right">#</th><th>{t("audColWhen")}</th><th>{t("audColActor")}</th><th>{t("audActionLabel")}</th><th>{t("audColEntity")}</th><th>{t("audColHash")}</th></tr></thead>
            <tbody>
              {rows.map((e) => {
                const isOpen = open === e.id;
                return (
                  <Fragment key={e.id}>
                    <tr className="clickable" onClick={() => setOpen(isOpen ? null : e.id)} data-testid={`audit-row-${e.sequence}`}>
                      <td>
                        <button type="button" className="audit-toggle" aria-expanded={isOpen} aria-label={t("audToggleDetailsAria", { action: t(isOpen ? "rqHide" : "rqShow"), seq: e.sequence })}
                          onClick={(ev) => { ev.stopPropagation(); setOpen(isOpen ? null : e.id); }} data-testid={`audit-toggle-${e.sequence}`}>
                          {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        </button>
                      </td>
                      <td className="right num">{e.sequence}</td>
                      <td><span className="cell-text-2">{formatDateTime(e.occurred_at)}</span></td>
                      <td><span className="cell-text-2" title={e.actor_email || e.actor_user_id || undefined}>{e.actor_email || (e.actor_user_id ? <span className="mono small">{e.actor_user_id}</span> : <span className="muted">{t("audSystemActor")}</span>)}</span></td>
                      <td><span className="audit-action">{auditActionLabel(e.action, lang)}</span><span className="mono audit-action-raw">{e.action}</span></td>
                      <td><EntityCell type={e.entity_type} id={e.entity_id} lang={lang} /></td>
                      <td className="mono small hash" title={e.event_hash}>{e.event_hash.slice(0, 16)}…</td>
                    </tr>
                    {isOpen && (
                      <tr className="expand"><td colSpan={7}>
                        <p className="kicker">{t("audEventDetails")}</p>
                        <pre className="mono small audit-meta" data-testid="audit-event-detail">{JSON.stringify({ request_id: e.request_id, metadata: e.metadata, previous_event_hash: e.previous_event_hash, event_hash: e.event_hash }, null, 2)}</pre>
                      </td></tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </DataTable>
        </Card>
      )}
      {result && <Pager meta={result.meta} onPage={(p) => { setF({ page: p }); setOpen(null); }} />}
    </div>
  );
}
