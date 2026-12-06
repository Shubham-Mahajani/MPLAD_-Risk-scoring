import { useMemo, useState } from "react";
import { errorMessage, useApi } from "../../shared/api";
import { invalidate, useDebounced, useFetch } from "../../shared/hooks";
import { Badge, Card, ConfirmDialog, DataTable, Drawer, Empty, ErrorNote, FilterBar, FormField, PageHeader, Select, Skeleton, Tag, formatDateTime, useToast } from "../../shared/ui";
import { ROLE_LABELS, useMe } from "../../app/MeContext";
import "./admin.css";

const SCOPED = ["MP_OFFICE", "DISTRICT_AUTHORITY", "DISTRICT_AUDITOR"];
const DEFAULT_ROLES = ["MP_OFFICE", "DISTRICT_AUTHORITY", "IMPLEMENTING_AGENCY", "DISTRICT_AUDITOR", "PLATFORM_ADMIN"];
const ROLE_HELP = {
  MP_OFFICE: "District-scoped. Read-only view of projects, risk signals and dashboards in the assigned jurisdictions.",
  DISTRICT_AUTHORITY: "District-scoped. Imports data, manages the project lifecycle and runs risk analysis in the assigned jurisdictions.",
  DISTRICT_AUDITOR: "District-scoped. Reviews risk signals, imports and the audit trail in the assigned jurisdictions.",
  IMPLEMENTING_AGENCY: "Agency-scoped. Sees only projects assigned to the linked agency and reports progress on them.",
  PLATFORM_ADMIN: "Platform-wide administration of users and access. Sees metadata and audit trail; project access is logged as support access.",
};
const NO_ROLE_HELP = "No role: the account can sign in but has no access to any data.";

function scopeOf(u) {
  return u.agency ? [u.agency.name] : u.jurisdictions.map((j) => j.name);
}

function AccessEditor({ user, roles, jurisdictions, agencies, onSaved, onClose, isSelf }) {
  const api = useApi();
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
      toast.success(`Access updated for ${user.display_name || user.email}`);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const lastAdmin = error?.code === "INVALID_STATE_TRANSITION";

  return (
    <form className="editor-form" onSubmit={save} data-testid={`access-editor-${user.id}`}>
      <FormField label="Role">
        {(p) => (
          <Select {...p} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} data-testid="access-role-select" data-autofocus
            options={roles.map((r) => ({ value: r, label: ROLE_LABELS[r] || r }))} placeholder="No role (no data access)" />
        )}
      </FormField>
      <p className="role-help small" data-testid="role-help">{form.role ? ROLE_HELP[form.role] : NO_ROLE_HELP}</p>
      {SCOPED.includes(form.role) && (
        <fieldset className="field" data-testid="access-jurisdictions">
          <legend className="field-label">Jurisdiction scope</legend>
          <div className="checks">
            {jurisdictions.map((j) => (
              <label key={j.id} className="check">
                <input type="checkbox" checked={form.jurisdiction_ids.includes(j.id)} onChange={() => toggleJ(j.id)} data-testid={`access-jurisdiction-${j.id}`} />
                {j.name} <span className="muted small">{j.jurisdiction_type.toLowerCase()}</span>
              </label>
            ))}
          </div>
          {form.jurisdiction_ids.length === 0 && <p className="hint">No jurisdiction selected: this user will see no data.</p>}
        </fieldset>
      )}
      {form.role === "IMPLEMENTING_AGENCY" && (
        <FormField label="Agency" required hint="Required for Implementing Agency users.">
          {(p) => (
            <Select {...p} value={form.agency_id} onChange={(e) => setForm({ ...form, agency_id: e.target.value })} data-testid="access-agency-select"
              options={agencies.map((a) => ({ value: a.id, label: a.name }))} placeholder="Select agency" />
          )}
        </FormField>
      )}
      <label className="check"><input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} data-testid="access-active-checkbox" /> Account active</label>
      {isSelf && <p className="hint">You are editing your own account. Removing your own administrator access signs you out of this page.</p>}
      {lastAdmin ? (
        <div className="error-note" role="alert" data-testid="access-error">
          <strong>At least one active Platform Administrator must remain.</strong> Assign another administrator first, then change this account.
        </div>
      ) : <ErrorNote error={error} testId="access-error" />}
      <div className="actions">
        <button type="button" className="btn btn-ghost" onClick={onClose} data-testid="access-cancel-btn">Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={busy} data-testid="access-save-btn">{busy ? "Saving…" : "Save access"}</button>
      </div>
    </form>
  );
}

export default function AdminUsersPage() {
  const api = useApi();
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
      toast.success(`${u.display_name || u.email} ${active ? "activated" : "deactivated"}`);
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
      <PageHeader kicker="Platform administration" title="Users and access" />
      <p className="muted small">New accounts start with no role and no data access. Changes take effect on the user's next request and are written to the audit trail.</p>
      <ErrorNote error={error} />
      {toggleError && (toggleError.code === "INVALID_STATE_TRANSITION"
        ? <div className="error-note" role="alert" data-testid="toggle-error"><strong>At least one active Platform Administrator must remain.</strong> Assign another administrator before deactivating this one.</div>
        : <ErrorNote error={toggleError} testId="toggle-error" />)}
      {!data && !error && <Skeleton lines={6} />}
      {data && (
        <>
          <FilterBar testId="users-filters">
            <label className="field grow"><span className="field-label">Search users</span>
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or email" data-testid="users-search" />
            </label>
            <label className="field"><span className="field-label">Role</span>
              <Select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} data-testid="users-role-filter" placeholder="All roles"
                options={[...data.roles.map((r) => ({ value: r, label: ROLE_LABELS[r] || r })), { value: "NONE", label: "Awaiting access" }]} />
            </label>
          </FilterBar>
          {users.length === 0 ? <Empty title="No users match" testId="users-empty">Try a different search or role filter.</Empty> : (
            <Card flush>
              <DataTable caption="Users" testId="users-table-wrap">
                <thead><tr><th>User</th><th>Role</th><th>Scope</th><th>Active</th><th>Last sign-in</th><th><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {users.map((u) => {
                    const scope = scopeOf(u);
                    return (
                      <tr key={u.id} data-testid={`user-row-${u.email}`}>
                        <td><div className="user-cell"><span>{u.display_name}</span><span className="muted small">{u.email}{u.id === me.id && " (you)"}</span></div></td>
                        <td>{u.role ? <Badge tone="accent">{ROLE_LABELS[u.role]}</Badge> : <Tag tone="warn">Awaiting access</Tag>}</td>
                        <td className="small">
                          {scope.length ? <span className="scope-chips">{scope.map((n) => <Badge key={n} tone="muted">{n}</Badge>)}</span> : <span className="muted">—</span>}
                        </td>
                        <td>
                          <label className="toggle">
                            <input type="checkbox" role="switch" checked={u.is_active} disabled={busyId === u.id} onChange={() => onToggle(u)} data-testid={`active-toggle-${u.email}`} aria-label={`${u.is_active ? "Deactivate" : "Activate"} ${u.email}`} />
                            <span className="small">{u.is_active ? "Active" : "Disabled"}</span>
                          </label>
                        </td>
                        <td className="small">{u.last_login_at ? formatDateTime(u.last_login_at) : <span className="muted">Never</span>}</td>
                        <td className="right"><button type="button" className="btn btn-ghost" onClick={() => setEditing(u.id)} data-testid={`edit-access-btn-${u.email}`}>Edit access</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </DataTable>
            </Card>
          )}
          <Drawer open={Boolean(editingUser)} onClose={() => setEditing(null)} title={editingUser ? `Edit access: ${editingUser.display_name || editingUser.email}` : ""} testId="access-drawer">
            {editingUser && (editorReady
              ? <AccessEditor key={editingUser.id} user={editingUser} {...data} isSelf={editingUser.id === me.id} onSaved={saved} onClose={() => setEditing(null)} />
              : <Skeleton lines={5} />)}
          </Drawer>
          <ConfirmDialog open={Boolean(deactivate)} danger busy={busyId === deactivate?.id} title="Deactivate this account?" confirmLabel="Deactivate" testId="deactivate-dialog"
            message={deactivate && <>{deactivate.display_name || deactivate.email} will immediately lose access. Their history is kept and you can reactivate the account at any time.{deactivate.id === me.id && " This is your own account."}</>}
            onCancel={() => setDeactivate(null)} onConfirm={() => setActive(deactivate, false)} />
        </>
      )}
    </div>
  );
}
