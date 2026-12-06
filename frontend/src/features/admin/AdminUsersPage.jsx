import { useCallback, useEffect, useState } from "react";
import { errorMessage, useApi } from "../../shared/api";
import { ErrorNote, PageHeader, Spinner, Tag, formatDateTime } from "../../shared/ui";
import { ROLE_LABELS, useMe } from "../../app/MeContext";

const SCOPED = ["MP_OFFICE", "DISTRICT_AUTHORITY", "DISTRICT_AUDITOR"];

function AccessEditor({ user, roles, jurisdictions, agencies, onSaved }) {
  const api = useApi();
  const [form, setForm] = useState({
    role: user.role || "", jurisdiction_ids: user.jurisdictions.map((j) => j.id), agency_id: user.agency_id || "", is_active: user.is_active,
  });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const toggleJ = (id) => setForm((f) => ({ ...f, jurisdiction_ids: f.jurisdiction_ids.includes(id) ? f.jurisdiction_ids.filter((x) => x !== id) : [...f.jurisdiction_ids, id] }));

  const save = async () => {
    setBusy(true);
    try {
      await api.patch(`/admin/users/${user.id}`, {
        role: form.role || null, is_active: form.is_active,
        jurisdiction_ids: SCOPED.includes(form.role) ? form.jurisdiction_ids : [],
        agency_id: form.role === "IMPLEMENTING_AGENCY" ? form.agency_id || null : null,
      });
      setError(null);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="editor" data-testid={`access-editor-${user.id}`}>
      <label className="field"><span>Role</span>
        <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} data-testid="access-role-select">
          <option value="">No role (no data access)</option>
          {roles.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
        </select>
      </label>
      {SCOPED.includes(form.role) && (
        <fieldset className="field" data-testid="access-jurisdictions">
          <span>Jurisdiction scope</span>
          <div className="checks">
            {jurisdictions.map((j) => (
              <label key={j.id} className="check">
                <input type="checkbox" checked={form.jurisdiction_ids.includes(j.id)} onChange={() => toggleJ(j.id)} data-testid={`access-jurisdiction-${j.id}`} />
                {j.name} <span className="muted small">{j.jurisdiction_type.toLowerCase()}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {form.role === "IMPLEMENTING_AGENCY" && (
        <label className="field"><span>Agency</span>
          <select value={form.agency_id} onChange={(e) => setForm({ ...form, agency_id: e.target.value })} data-testid="access-agency-select">
            <option value="">Select agency</option>
            {agencies.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
      )}
      <label className="check"><input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} data-testid="access-active-checkbox" /> Account active</label>
      <ErrorNote error={error} testId="access-error" />
      <div className="actions"><button className="btn btn-primary" onClick={save} disabled={busy} data-testid="access-save-btn">{busy ? "Saving…" : "Save access"}</button></div>
    </div>
  );
}

export default function AdminUsersPage() {
  const api = useApi();
  const { me, reload: reloadMe } = useMe();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(null);

  const load = useCallback(async () => {
    try {
      const [u, r, j, a] = await Promise.all([api.get("/admin/users"), api.get("/auth/roles"), api.get("/jurisdictions"), api.get("/agencies")]);
      setData({ users: u.data.data, roles: r.data.data, jurisdictions: j.data.data, agencies: a.data.data });
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [api]);
  useEffect(() => { load(); }, [load]);

  const saved = () => { setEditing(null); load(); reloadMe(); };
  return (
    <div className="page" data-testid="admin-users-page">
      <PageHeader kicker="Platform administration" title="Users and access" />
      <p className="muted small">New accounts start with no role and no data access. Changes take effect on the user's next request and are written to the audit trail.</p>
      <ErrorNote error={error} />
      {!data && !error && <Spinner />}
      {data && (
        <div className="table-wrap">
          <table className="table" data-testid="users-table">
            <thead><tr><th>User</th><th>Role</th><th>Scope</th><th>Status</th><th>Last seen</th><th /></tr></thead>
            <tbody>
              {data.users.map((u) => (
                <UserRow key={u.id} u={u} me={me} data={data} editing={editing === u.id} onEdit={() => setEditing(editing === u.id ? null : u.id)} onSaved={saved} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function UserRow({ u, me, data, editing, onEdit, onSaved }) {
  const scope = u.agency ? u.agency.name : u.jurisdictions.map((j) => j.name).join(", ");
  return (
    <>
      <tr data-testid={`user-row-${u.email}`}>
        <td><div>{u.display_name}</div><div className="muted small">{u.email}{u.id === me.id && " (you)"}</div></td>
        <td>{u.role ? ROLE_LABELS[u.role] : <Tag tone="warn">Awaiting access</Tag>}</td>
        <td className="small">{scope || <span className="muted">—</span>}</td>
        <td><Tag tone={u.is_active ? "ok" : "muted"}>{u.is_active ? "Active" : "Disabled"}</Tag></td>
        <td className="small">{formatDateTime(u.last_login_at)}</td>
        <td className="right"><button className="btn btn-ghost" onClick={onEdit} data-testid={`edit-access-btn-${u.email}`}>{editing ? "Close" : "Edit access"}</button></td>
      </tr>
      {editing && <tr className="expand"><td colSpan={6}><AccessEditor user={u} {...data} onSaved={onSaved} /></td></tr>}
    </>
  );
}
