// Dev-only: renders the whole signed-in workspace without Clerk, plus a discreet "Preview tools" button (role / mock-data switcher).
// Never bundled in normal builds (App.js only requires this file when REACT_APP_UI_PREVIEW=true).
import { useEffect, useRef, useState } from "react";
import { Check, SlidersHorizontal, X } from "lucide-react";
import { MeProvider, ROLE_LABELS } from "../app/MeContext";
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

/** Role switcher rows for the profile menu (preview only). */
export function PreviewRoleItems() {
  const cur = getPreviewRole();
  return (
    <>
      <div className="menu-sep" role="separator" />
      <div className="menu-label" role="none" aria-hidden="true">Preview role</div>
      {ROLES.map((r) => (
        <button key={r} type="button" role="menuitemradio" aria-checked={cur === r} className="menu-item" tabIndex={-1}
          onClick={() => reloadWith(() => setPreviewRole(r))} data-testid={`menu-role-${r}`}>
          <span className="menu-check">{cur === r && <Check size={14} aria-hidden="true" />}</span>{ROLE_LABELS[r] || r}
        </button>
      ))}
    </>
  );
}

function PreviewTools() {
  const [open, setOpen] = useState(false);
  const btn = useRef(null);
  const panel = useRef(null);
  const role = getPreviewRole();
  const mode = getMockMode();

  useEffect(() => {
    if (!open) return undefined;
    panel.current?.querySelector("button")?.focus();
    const onKey = (e) => { if (e.key === "Escape") { setOpen(false); btn.current?.focus(); } };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="pv" data-testid="preview-switcher" data-preview-ignore="true">
      {open && (
        <div className="pv-panel" ref={panel} role="dialog" aria-label="Preview tools" id="pv-panel">
          <div className="pv-head"><strong>Preview tools</strong><span>Mock data, no sign-in</span>
            <button type="button" className="pv-x" aria-label="Hide preview tools" onClick={() => { setOpen(false); btn.current?.focus(); }}><X size={14} aria-hidden="true" /></button>
          </div>
          <div className="pv-label" id="pv-role-l">View as</div>
          <div className="pv-roles" role="radiogroup" aria-labelledby="pv-role-l" data-testid="preview-role-select">
            {ROLES.map((r) => (
              <button key={r} type="button" role="radio" aria-checked={role === r} className={`pv-opt${role === r ? " on" : ""}`}
                onClick={() => role !== r && reloadWith(() => setPreviewRole(r))}>{ROLE_LABELS[r] || r}</button>
            ))}
          </div>
          <div className="pv-label" id="pv-mode-l">Data state</div>
          <div className="pv-chips" role="radiogroup" aria-labelledby="pv-mode-l" data-testid="preview-mock-select">
            {MOCK_MODES.map((m) => (
              <button key={m} type="button" role="radio" aria-checked={mode === m} className={`pv-chip${mode === m ? " on" : ""}`}
                onClick={() => mode !== m && reloadWith(() => setMockMode(m))}>{m}</button>
            ))}
          </div>
        </div>
      )}
      <button type="button" ref={btn} className="pv-fab" aria-label="Preview tools" aria-expanded={open} aria-controls="pv-panel" title="Preview tools" onClick={() => setOpen((o) => !o)}>
        <SlidersHorizontal size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

export default function PreviewShell({ children }) {
  useEffect(() => { document.documentElement.dataset.preview = "true"; }, []);
  return (
    <>
      <MeProvider>{children}</MeProvider>
      <PreviewTools />
    </>
  );
}
