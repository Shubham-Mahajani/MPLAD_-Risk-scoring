import { useMemo, useState } from "react";
import { errorMessage, useApi } from "../../shared/api";
import { invalidate, useDebounced, useFetch } from "../../shared/hooks";
import { Badge, Card, ConfirmDialog, DataTable, Drawer, Empty, ErrorNote, FilterBar, FormField, PageHeader, Select, Skeleton, Switch, Tag, formatDateTime, useToast } from "../../shared/ui";
import { useMe } from "../../app/MeContext";
import { useLang } from "../../app/lang";
import { labelRole } from "../../shared/constants";
import "./admin.css";

const SCOPED = ["MP_OFFICE", "DISTRICT_AUTHORITY", "DISTRICT_AUDITOR"];
const DEFAULT_ROLES = ["MP_OFFICE", "DISTRICT_AUTHORITY", "IMPLEMENTING_AGENCY", "DISTRICT_AUDITOR", "PLATFORM_ADMIN"];
const ROLE_HELP_KEYS = {
  MP_OFFICE: "admRoleHelpMP",
  DISTRICT_AUTHORITY: "admRoleHelpDA",
  DISTRICT_AUDITOR: "admRoleHelpAud",
  IMPLEMENTING_AGENCY: "admRoleHelpIA",
  PLATFORM_ADMIN: "admRoleHelpAdmin",
};

const plainName = (u) => (u.display_name || "").replace(/\s*\([^)]*\)\s*$/, "").trim() || u.email;
const initialsOf = (u) => {
  const src = plainName(u);
  const parts = src.includes("@") ? src.split("@")[0].split(/[._-]+/) : src.split(/\s+/);
  return (parts.filter(Boolean).slice(0, 2).map((p) => p[0]).join("") || "?").toUpperCase();
};

function scopeOf(u) {
  return u.agency ? [u.agency.name] : (u.jurisdictions || []).map((j) => j.name);
}

function AccessEditor({ user, roles: rolesIn, jurisdictions: jurIn, agencies: agIn, onSaved, onClose, isSelf }) {
  const api = useApi();
  const { lang, t } = useLang();
  const toast = useToast();
  // Never trust list shapes at mount time (cache/304/partial responses): normalise to arrays.
  const roles = Array.isArray(rolesIn) ? rolesIn : DEFAULT_ROLES;
  const jurisdictions = Array.isArray(jurIn) ? jurIn : [];
  const agencies = Array.isArray(agIn) ? agIn : [];
  const [form, setForm] = useState({
    role: user.role || "", jurisdiction_ids: (user.jurisdictions || []).map((j) => j.id), agency_id: user.agency_id || "", is_active: user.is_active,
  });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const toggleJ = (id) => setForm((f) => ({ ...f, jurisdiction_ids: f.jurisdiction_ids.includes(id) ? f.jurisdiction_ids.filter((x) => x !== id) : [...f.jurisdiction_ids, id] }));

  const save = async (e) => {
    e?.preventDefault();
    setBusy(true);
    try {
      await api.patch(`/admin/users/${user.id}`, {
        role: form.role || null, is_active: form.is_active,
        jurisdiction_ids: SCOPED.includes(form.role) ? form.jurisdiction_ids : [],
        agency_id: form.role === "IMPLEMENTING_AGENCY" ? form.agency_id || null : null,
      });
      setError(null);
      toast.success(t("admAccessUpdated", { name: user.display_name || user.email }));
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const lastAdmin = error?.code === "INVALID_STATE_TRANSITION";
  const jurTypeLabel = (jt) => {
    const k = String(jt || "").toUpperCase();
    if (k === "DISTRICT") return t("admJurDistrict");
    if (k === "CONSTITUENCY") return t("admJurConstituency");
    return String(jt || "").toLowerCase();
  };

  return (
    <form className="editor-form" onSubmit={save} noValidate data-testid={`access-editor-${user.id}`}>
      <FormField label={t("admRoleLabel")}>
        {(p) => (
          <Select {...p} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} data-testid="access-role-select" data-autofocus
            options={roles.map((r) => ({ value: r, label: labelRole(r, lang) }))} placeholder={t("admRolePlaceholder")} />
        )}
      </FormField>
      <p className="role-help small" data-testid="role-help">{form.role && ROLE_HELP_KEYS[form.role] ? t(ROLE_HELP_KEYS[form.role]) : t("admRoleHelpNone")}</p>
      {SCOPED.includes(form.role) && (
        <fieldset className="field" data-testid="access-jurisdictions">
          <legend className="field-label">{t("admJurisdictionScope")}</legend>
          <div className="checks">
            {jurisdictions.map((j) => (
              <label key={j.id} className="check">
                <input type="checkbox" checked={form.jurisdiction_ids.includes(j.id)} onChange={() => toggleJ(j.id)} data-testid={`access-jurisdiction-${j.id}`} />
                {j.name} <span className="muted small">{jurTypeLabel(j.jurisdiction_type)}</span>
              </label>
            ))}
          </div>
          {form.jurisdiction_ids.length === 0 && <p className="hint">{t("admNoJurisdictionHint")}</p>}
        </fieldset>
      )}
      {form.role === "IMPLEMENTING_AGENCY" && (
        <FormField label={t("projColAgencyShort")} required hint={t("admAgencyHint")}>
          {(p) => (
            <Select {...p} value={form.agency_id} onChange={(e) => setForm({ ...form, agency_id: e.target.value })} data-testid="access-agency-select"
              options={agencies.map((a) => ({ value: a.id, label: a.name }))} placeholder={t("asgSelect")} />
          )}
        </FormField>
      )}
      <label className="check"><input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} data-testid="access-active-checkbox" /> {t("admAccountActive")}</label>
      {isSelf && <p className="hint">{t("admSelfHint")}</p>}
      {lastAdmin ? (
        <div className="error-note" role="alert" data-testid="access-error">
          <strong>{t("admLastAdminTitle")}</strong> {t("admLastAdminBody")}
        </div>
      ) : <ErrorNote error={error} testId="access-error" />}
      <div className="actions">
        <button type="button" className="btn btn-ghost" onClick={onClose} data-testid="access-cancel-btn">{t("commonCancel")}</button>
        <button type="submit" className="btn btn-primary" disabled={busy} data-testid="access-save-btn">{busy ? t("recSaving") : t("admSaveAccess")}</button>
      </div>
    </form>
  );
}

export default function AdminUsersPage() {
  const api = useApi();
  const { lang, t } = useLang();
  const toast = useToast();
  const { me, reload: reloadMe } = useMe();
  const [editing, setEditing] = useState(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [deactivate, setDeactivate] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [toggleError, setToggleError] = useState(null);

  const fu = useFetch("/admin/users");
  const fr = useFetch("/auth/roles");
  const fj = useFetch("/jurisdictions", {}, { enabled: Boolean(editing) });
  const fa = useFetch("/agencies", {}, { enabled: Boolean(editing) });
  const error = fu.error || fr.error || (editing ? fj.error || fa.error : null);
  const roles = useMemo(() => fr.data || DEFAULT_ROLES, [fr.data]);
  const data = useMemo(
    () => (fu.data ? { users: fu.data, roles, jurisdictions: fj.data || [], agencies: fa.data || [] } : null),
    [fu.data, roles, fj.data, fa.data]
  );
  const editorReady = Array.isArray(fj.data) && Array.isArray(fa.data);
  const editorFailed = Boolean(editing) && !editorReady && Boolean(fj.error || fa.error);
  const retryEditor = () => { fj.reload(); fa.reload(); };
  const load = async () => { invalidate("/admin/users"); };
  const dSearch = useDebounced(search, 300);

  const users = useMemo(() => {
    const q = dSearch.trim().toLowerCase();
    return (data?.users || []).filter((u) => (!roleFilter || (roleFilter === "NONE" ? !u.role : u.role === roleFilter))
      && (!q || `${u.display_name || ""} ${u.email}`.toLowerCase().includes(q)));
  }, [data, dSearch, roleFilter]);

  const saved = () => { setEditing(null); load(); reloadMe(); };

  const setActive = async (u, active) => {
    setBusyId(u.id);
    setToggleError(null);
    try {
      await api.patch(`/admin/users/${u.id}`, {
        role: u.role || null, is_active: active,
        jurisdiction_ids: SCOPED.includes(u.role) ? (u.jurisdictions || []).map((j) => j.id) : [],
        agency_id: u.role === "IMPLEMENTING_AGENCY" ? u.agency_id || null : null,
      });
      toast.success(t(active ? "admUserActivated" : "admUserDeactivated", { name: u.display_name || u.email }));
      await load();
      if (u.id === me?.id) reloadMe();
    } catch (err) {
      setToggleError(errorMessage(err));
    } finally {
      setBusyId(null);
      setDeactivate(null);
    }
  };
  const onToggle = (u) => (u.is_active ? setDeactivate(u) : setActive(u, true));
  const editingUser = data?.users.find((u) => u.id === editing);

  return (
    <div className="page" data-testid="admin-users-page">
      <PageHeader kicker={t("admKicker")} title={t("admTitle")} />
      <p className="muted small">{t("admIntro")}</p>
      <ErrorNote error={error} />
      {toggleError && (toggleError.code === "INVALID_STATE_TRANSITION"
        ? <div className="error-note" role="alert" data-testid="toggle-error"><strong>{t("admLastAdminTitle")}</strong> {t("admLastAdminDeactivate")}</div>
        : <ErrorNote error={toggleError} testId="toggle-error" />)}
      {!data && !error && <Skeleton lines={6} />}
      {data && (
        <>
          <FilterBar testId="users-filters">
            <label className="field grow"><span className="field-label">{t("admSearchUsers")}</span>
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("admSearchPlaceholder")} data-testid="users-search" />
            </label>
            <label className="field"><span className="field-label">{t("admRoleLabel")}</span>
              <Select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} data-testid="users-role-filter" placeholder={t("admAllRoles")}
                options={[...data.roles.map((r) => ({ value: r, label: labelRole(r, lang) })), { value: "NONE", label: t("admAwaitingAccess") }]} />
            </label>
          </FilterBar>
          {users.length === 0 ? <Empty title={t("admEmptyTitle")} testId="users-empty">{t("admEmptyBody")}</Empty> : (
            <Card flush>
              <DataTable caption={t("admTableCaption")} testId="users-table-wrap" className="users-table" responsive="none">
                <colgroup><col style={{ width: "24%" }} /><col style={{ width: "16%" }} /><col style={{ width: "23%" }} /><col style={{ width: "12%" }} /><col style={{ width: "13%" }} /><col style={{ width: "12%" }} /></colgroup>
                <thead><tr><th>{t("admColUser")}</th><th>{t("admRoleLabel")}</th><th>{t("admColScope")}</th><th>{t("admColActive")}</th><th>{t("admColLastSignIn")}</th><th><span className="sr-only">{t("admColActionsSr")}</span></th></tr></thead>
                <tbody>
                  {users.map((u) => {
                    const scope = scopeOf(u);
                    return (
                      <tr key={u.id} data-testid={`user-row-${u.email}`}>
                        <td>
                          <div className="user-cell">
                            <span className="avatar user-avatar" aria-hidden="true">{initialsOf(u)}</span>
                            <div className="user-text">
                              <span className="user-name" title={plainName(u)}>{plainName(u)}</span>
                              <span className="muted small user-mail" title={u.email}>{u.email}{u.id === me?.id && t("admYouTag")}</span>
                            </div>
                          </div>
                        </td>
                        <td className="nowrap">{u.role ? <Badge tone="accent">{labelRole(u.role, lang)}</Badge> : <Tag tone="warn">{t("admAwaitingAccess")}</Tag>}</td>
                        <td className="small">
                          {scope.length ? (
                            <span className="scope-chips" aria-label={scope.join(", ")}>
                              {scope.slice(0, 2).map((n) => <span key={n} className="badge tag-muted scope-chip" title={n}>{n}</span>)}
                              {scope.length > 2 && <span className="badge tag-muted scope-chip scope-more" title={scope.join(", ")}>+{scope.length - 2}</span>}
                            </span>
                          ) : <span className="muted">—</span>}
                        </td>
                        <td className="nowrap">
                          <Switch checked={u.is_active} disabled={busyId === u.id} onChange={() => onToggle(u)} testId={`active-toggle-${u.email}`}
                            label={u.is_active ? t("admActiveStatus") : t("admDisabledStatus")}
                            aria-label={t("admToggleUserAria", { action: t(u.is_active ? "admDeactivateWord" : "admActivateWord"), email: u.email })} />
                        </td>
                        <td className="small nowrap">{u.last_login_at ? (() => { const [d, ...r] = String(formatDateTime(u.last_login_at)).split(", "); return <span className="signin"><span>{d}</span>{r.length > 0 && <span className="muted">{r.join(", ")}</span>}</span>; })() : <span className="muted">{t("admNeverSignedIn")}</span>}</td>
                        <td className="right nowrap"><button type="button" className="btn btn-ghost btn-edit" onClick={() => setEditing(u.id)} data-testid={`edit-access-btn-${u.email}`}>{t("admEditAccess")}</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </DataTable>
            </Card>
          )}
          <Drawer open={Boolean(editingUser)} onClose={() => setEditing(null)} title={editingUser ? t("admEditAccessDrawer", { name: editingUser.display_name || editingUser.email }) : ""} testId="access-drawer">
            {editingUser && (editorReady
              ? <AccessEditor key={editingUser.id} user={editingUser} {...data} isSelf={editingUser.id === me?.id} onSaved={saved} onClose={() => setEditing(null)} />
              : editorFailed
                ? <div className="editor-form"><ErrorNote error={fj.error || fa.error} testId="access-load-error" /><div className="actions"><button type="button" className="btn btn-primary" onClick={retryEditor} data-testid="access-load-retry">{t("commonRetry")}</button></div></div>
                : <Skeleton lines={5} />)}
          </Drawer>
          <ConfirmDialog open={Boolean(deactivate)} danger busy={busyId === deactivate?.id} title={t("admDeactivateTitle")} confirmLabel={t("admDeactivateWord")} testId="deactivate-dialog"
            message={deactivate && t("admDeactivateMsg", { name: deactivate.display_name || deactivate.email, selfNote: deactivate.id === me?.id ? t("admDeactivateSelf") : "" })}
            onCancel={() => setDeactivate(null)} onConfirm={() => setActive(deactivate, false)} />
        </>
      )}
    </div>
  );
}
