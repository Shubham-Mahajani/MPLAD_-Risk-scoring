import { useMemo } from "react";
import axios from "axios";
import { useAuth } from "@clerk/react";

export const API_BASE = `${process.env.REACT_APP_BACKEND_URL}/api/v1`;

export function useApi() {
  const { getToken } = useAuth();
  return useMemo(() => {
    const client = axios.create({ baseURL: API_BASE });
    client.interceptors.request.use(async (cfg) => {
      const token = await getToken();
      if (token) cfg.headers.Authorization = `Bearer ${token}`;
      return cfg;
    });
    return client;
  }, [getToken]);
}

export function errorMessage(err) {
  const e = err?.response?.data?.error;
  if (e) return { code: e.code, message: e.message, details: e.details || [], requestId: e.request_id };
  return { code: "NETWORK_ERROR", message: "The server could not be reached.", details: [] };
}
