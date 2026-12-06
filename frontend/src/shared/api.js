import { useMemo, useRef } from "react";
import axios from "axios";
import { useAuth } from "@clerk/react";

// REACT_APP_BACKEND_URL may be unset (e.g. UI preview mode); fall back to a same-origin path instead of "undefined/...".
export const API_BASE = `${process.env.REACT_APP_BACKEND_URL || ""}/api/v1`;

function useClerkApi() {
  const { getToken } = useAuth();
  const getTokenRef = useRef(getToken);
  getTokenRef.current = getToken;
  return useMemo(() => {
    const client = axios.create({ baseURL: API_BASE });
    client.interceptors.request.use(async (cfg) => {
      const token = await getTokenRef.current();
      if (token) cfg.headers.Authorization = `Bearer ${token}`;
      return cfg;
    });
    return client;
  }, []);
}

// Build-time switch: with REACT_APP_UI_PREVIEW unset the preview branch is dead code and is not bundled.
// Preview mode swaps Clerk-backed axios for a mock adapter (see src/preview/). The choice is constant per build,
// so hook order never changes.
const useApiImpl = process.env.REACT_APP_UI_PREVIEW === "true" ? require("../preview/mockApi").useMockApi : useClerkApi;

export function useApi() {
  return useApiImpl();
}

/** Clerk's useAuth, or a fixed stub in UI preview mode (where there is no ClerkProvider). Hook order is constant per build. */
const usePreviewAuth = () => ({ userId: "preview-user", getToken: async () => null });
export const useSafeAuth = process.env.REACT_APP_UI_PREVIEW === "true" ? usePreviewAuth : useAuth;

export function errorMessage(err) {
  const e = err?.response?.data?.error;
  if (e) return { code: e.code, message: e.message, details: e.details || [], requestId: e.request_id };
  return { code: "NETWORK_ERROR", message: "The server could not be reached.", details: [] };
}

/** Drop undefined/null/"" params so they are not sent as empty query strings. */
export function cleanParams(params) {
  const out = {};
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") out[k] = v;
  });
  return out;
}

/** Split an axios response into the API envelope parts: { data, meta }. */
export function unwrap(res) {
  const body = res?.data;
  return { data: body?.data ?? null, meta: body?.meta ?? {} };
}

/** True when the error is an HTTP 403 (use to render the "no permission" state). */
export function isForbidden(err) {
  return err?.response?.status === 403;
}
