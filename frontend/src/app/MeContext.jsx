import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useApi, errorMessage } from "../shared/api";

const MeContext = createContext(null);

export function MeProvider({ children }) {
  const api = useApi();
  const [state, setState] = useState({ me: null, error: null, loading: true });

  const reload = useCallback(async () => {
    try {
      const res = await api.get("/auth/me");
      setState({ me: res.data.data, error: null, loading: false });
    } catch (err) {
      setState({ me: null, error: errorMessage(err), loading: false });
    }
  }, [api]);

  useEffect(() => { reload(); }, [reload]);
  return <MeContext.Provider value={{ ...state, reload }}>{children}</MeContext.Provider>;
}

export function useMe() {
  return useContext(MeContext);
}

export function useCan() {
  const { me } = useMe();
  return (permission) => Boolean(me?.permissions?.includes(permission));
}

export function scopeIds(me) {
  const ids = new Set();
  (me?.jurisdictions || []).forEach((j) => {
    ids.add(j.id);
    if (j.jurisdiction_type === "CONSTITUENCY" && j.parent_jurisdiction_id) ids.add(j.parent_jurisdiction_id);
  });
  return ids;
}

export const ROLE_LABELS = {
  MP_OFFICE: "MP Office",
  DISTRICT_AUTHORITY: "District Authority",
  IMPLEMENTING_AGENCY: "Implementing Agency",
  DISTRICT_AUDITOR: "District Auditor",
  PLATFORM_ADMIN: "Platform Administrator",
};
