// Dev-only: renders the whole signed-in workspace without Clerk, plus a floating role / mock-state switcher.
import { MeProvider } from "../app/MeContext";
import { getMockMode, getPreviewRole, MOCK_MODES, setMockMode, setPreviewRole } from "./role";
import { ROLES } from "./rbac";

function reloadWith(apply) {
  apply();
  // Drop ?role= / ?mock= so storage (just updated) is the source of truth, then reload for a clean in-memory state.
  const u = new URL(window.location.href);
  u.searchParams.delete("role");
  u.searchParams.delete("mock");
  window.location.assign(u.pathname + u.search + u.hash);
}

function Switcher() {
  const box = {
    position: "fixed", right: 8, bottom: 8, zIndex: 99999, display: "flex", gap: 6, alignItems: "center", padding: "4px 8px",
    background: "#1f1b16", color: "#fff", font: "11px/1.2 system-ui, sans-serif", borderRadius: 6, opacity: 0.92, boxShadow: "0 2px 8px rgba(0,0,0,.35)",
  };
  const sel = { font: "inherit", padding: "2px 4px", borderRadius: 4 };
  return (
    <div style={box} data-testid="preview-switcher" data-preview-ignore="true">
      <strong>UI PREVIEW</strong>
      <label>role{" "}
        <select style={sel} value={getPreviewRole()} onChange={(e) => reloadWith(() => setPreviewRole(e.target.value))} aria-label="Preview role" data-testid="preview-role-select">
          {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
      </label>
      <label>data{" "}
        <select style={sel} value={getMockMode()} onChange={(e) => reloadWith(() => setMockMode(e.target.value))} aria-label="Preview data state" data-testid="preview-mock-select">
          {MOCK_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      </label>
    </div>
  );
}

export default function PreviewShell({ children }) {
  return (
    <>
      <MeProvider>{children}</MeProvider>
      <Switcher />
    </>
  );
}
