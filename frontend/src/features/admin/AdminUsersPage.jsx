import { useMemo, useState } from "react";
import { errorMessage, useApi } from "../../shared/api";
import { invalidate, useDebounced, useFetch } from "../../shared/hooks";
import { Badge, Card, ConfirmDialog, DataTable, Drawer, Empty, ErrorNote, FilterBar, FormField, PageHeader, Select, Skeleton, Tag, formatDateTime, useToast } from "../../shared/ui";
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

function scopeOf(u) {
  return u.agency ? [u.agency.name] : u.jurisdictions.map((j) => j.name);
}

function AccessEditor({ user, roles, jurisdictions, agencies, onSaved, onClose, isSelf }) {
  const api = useApi();
  const { lang, t } = useLang();
  const toast = useToast();
  const [form, setForm] = useState({
    role: user.role || "", jurisdiction_ids: user.jurisdictions.map((j) => j.id), agency_id: user.agency_id || "", is_active: user.is_active,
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
    <form className="editor-form" onSubmit={save} data-testid={`access-editor-${user.id}`}>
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
  const editorReady = Boolean(fj.data && fa.data);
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
        jurisdiction_ids: SCOPED.includes(u.role) ? u.jurisdictions.map((j) => j.id) : [],
        agency_id: u.role === "IMPLEMENTING_AGENCY" ? u.agency_id || null : null,
      });
      toast.success(t(active ? "admUserActivated" : "admUserDeactivated", { name: u.display_name || u.email }));
      await load();
      if (u.id === me.id) reloadMe();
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
              <DataTable caption={t("admTableCaption")} testId="users-table-wrap">
                <thead><tr><th>{t("admColUser")}</th><th>{t("admRoleLabel")}</th><th>{t("admColScope")}</th><th>{t("admColActive")}</th><th>{t("admColLastSignIn")}</th><th><span className="sr-only">{t("admColActionsSr")}</span></th></tr></thead>
                <tbody>
                  {users.map((u) => {
                    const scope = scopeOf(u);
                    return (
                      <tr key={u.id} data-testid={`user-row-${u.email}`}>
                        <td><div className="user-cell"><span>{u.display_name}</span><span className="muted small">{u.email}{u.id === me.id && t("admYouTag")}</span></div></td>
                        <td>{u.role ? <Badge tone="accent">{labelRole(u.role, lang)}</Badge> : <Tag tone="warn">{t("admAwaitingAccess")}</Tag>}</td>
                        <td className="small">
                          {scope.length ? <span className="scope-chips">{scope.map((n) => <Badge key={n} tone="muted">{n}</Badge>)}</span> : <span className="muted">—</span>}
                        </td>
                        <td>
                          <label className="toggle">
                            <input type="checkbox" role="switch" checked={u.is_active} disabled={busyId === u.id} onChange={() => onToggle(u)} data-testid={`active-toggle-${u.email}`} aria-label={t("admToggleUserAria", { action: t(u.is_active ? "admDeactivateWord" : "admActivateWord"), email: u.email })} />
                            <span className="small">{u.is_active ? t("admActiveStatus") : t("admDisabledStatus")}</span>
                          </label>
                        </td>
                        <td className="small">{u.last_login_at ? formatDateTime(u.last_login_at) : <span className="muted">{t("admNeverSignedIn")}</span>}</td>
                        <td className="right"><button type="button" className="btn btn-ghost" onClick={() => setEditing(u.id)} data-testid={`edit-access-btn-${u.email}`}>{t("admEditAccess")}</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </DataTable>
            </Card>
          )}
          <Drawer open={Boolean(editingUser)} onClose={() => setEditing(null)} title={editingUser ? t("admEditAccessDrawer", { name: editingUser.display_name || editingUser.email }) : ""} testId="access-drawer">
            {editingUser && (editorReady
              ? <AccessEditor key={editingUser.id} user={editingUser} {...data} isSelf={editingUser.id === me.id} onSaved={saved} onClose={() => setEditing(null)} />
              : <Skeleton lines={5} />)}
          </Drawer>
          <ConfirmDialog open={Boolean(deactivate)} danger busy={busyId === deactivate?.id} title={t("admDeactivateTitle")} confirmLabel={t("admDeactivateWord")} testId="deactivate-dialog"
            message={deactivate && t("admDeactivateMsg", { name: deactivate.display_name || deactivate.email, selfNote: deactivate.id === me.id ? t("admDeactivateSelf") : "" })}
            onCancel={() => setDeactivate(null)} onConfirm={() => setActive(deactivate, false)} />
        </>
      )}
    </div>
  );
}
