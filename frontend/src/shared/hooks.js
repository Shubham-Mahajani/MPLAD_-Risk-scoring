import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useSafeAuth as useAuth } from "./api"; // Clerk useAuth (stubbed in UI preview mode)
import { cleanParams, errorMessage, unwrap, useApi } from "./api";

function toError(err) {
  return { ...errorMessage(err), status: err?.response?.status };
}

// ---------------------------------------------------------------------------
// Stale-while-revalidate cache. Keyed by user + path + sorted params so nothing
// is ever shared across users. Fresh for FRESH_MS (served without a request),
// stale entries are served instantly and revalidated in the background.
// ---------------------------------------------------------------------------
const FRESH_MS = 30000;
// Slow-changing reference data stays fresh much longer (still revalidated in the background when stale;
// any mutation calling invalidate(prefix) drops it immediately).
const REF_FRESH_MS = 600000;
const REF_PREFIXES = ["/jurisdictions", "/agencies", "/auth/roles", "/benchmarks", "/price-indices", "/risk-configs"];
function freshFor(path) {
  return REF_PREFIXES.some((p) => path.startsWith(p)) ? REF_FRESH_MS : FRESH_MS;
}
const MAX_ENTRIES = 200;
const cache = new Map(); // key -> {data, meta, ts, path}
const inflight = new Map(); // key -> {ctrl, subs, keep, promise}
const listeners = new Set(); // {path, bump}
let lastUser;

function stableKey(params) {
  const clean = cleanParams(params);
  return JSON.stringify(Object.keys(clean).sort().map((k) => [k, clean[k]]));
}

function cacheSet(key, entry) {
  cache.delete(key);
  cache.set(key, entry);
  if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value);
}

function request(api, key, path, params) {
  const existing = inflight.get(key);
  if (existing) return existing;
  const ctrl = new AbortController();
  const entry = { ctrl, subs: 0, keep: false, promise: null };
  entry.promise = api
    .get(path, { params, signal: ctrl.signal })
    .then((res) => {
      const { data, meta } = unwrap(res);
      const stored = { data, meta, ts: Date.now(), path };
      if (inflight.get(key) === entry) cacheSet(key, stored);
      return stored;
    })
    .finally(() => {
      if (inflight.get(key) === entry) inflight.delete(key);
    });
  inflight.set(key, entry);
  return entry;
}

/**
 * Drop cached GETs whose path starts with `prefix` (e.g. "/projects", "/risk-queue",
 * "/dashboard") and refetch any mounted useFetch on those paths. Call after mutations.
 */
export function invalidate(prefix = "") {
  for (const [key, v] of cache) if (v.path.startsWith(prefix)) cache.delete(key);
  for (const [key, e] of inflight) {
    if (key.split("|")[1].startsWith(prefix)) {
      inflight.delete(key);
      if (!e.keep) e.ctrl.abort();
    }
  }
  listeners.forEach((l) => l.path.startsWith(prefix) && l.bump());
}

/** Returns a stable prefetch(path, params) that warms the cache (hover/focus handlers). */
export function usePrefetch() {
  const api = useApi();
  const { userId } = useAuth();
  return useCallback(
    (path, params) => {
      const key = `${userId || "anon"}|${path}|${stableKey(params)}`;
      const hit = cache.get(key);
      if (hit && Date.now() - hit.ts < freshFor(path)) return;
      const e = request(api, key, path, cleanParams(params));
      e.keep = true;
      e.promise.catch(() => {});
    },
    [api, userId]
  );
}

/**
 * GET `path` with query `params` through the SWR cache. Aborts superseded requests,
 * dedupes identical in-flight ones, keeps previous data (same path) while new params load.
 * Returns { data, meta, loading, error, reload, isValidating }.
 * `loading` is true only when there is nothing to show yet.
 */
export function useFetch(path, params, { enabled = true } = {}) {
  const api = useApi();
  const { userId } = useAuth();
  const paramKey = stableKey(params);
  const key = enabled && path ? `${userId || "anon"}|${path}|${paramKey}` : null;
  const [tick, setTick] = useState(0);
  const [st, setSt] = useState({ path: null, data: null, meta: null, error: null, errKey: null, doneKey: null, valKey: null });
  const lastTick = useRef(0);
  const paramsRef = useRef({});
  paramsRef.current = cleanParams(params);

  if (lastUser !== userId) {
    if (lastUser !== undefined) {
      cache.clear();
      inflight.clear();
    }
    lastUser = userId;
  }

  useEffect(() => {
    if (!path) return undefined;
    const l = { path, bump: () => setTick((t) => t + 1) };
    listeners.add(l);
    return () => listeners.delete(l);
  }, [path]);

  useEffect(() => {
    if (!key) return undefined;
    const force = tick !== lastTick.current;
    lastTick.current = tick;
    const hit = cache.get(key);
    const fresh = hit && !force && Date.now() - hit.ts < freshFor(path);
    if (fresh) {
      setSt((s) => (s.data === hit.data && s.doneKey === key && !s.valKey && !s.errKey
        ? s : { path, data: hit.data, meta: hit.meta, doneKey: key, valKey: null, errKey: null, error: null }));
      return undefined;
    }
    setSt((s) => ({ ...(hit ? { ...s, path, data: hit.data, meta: hit.meta } : s), valKey: hit ? key : null, errKey: null, error: null }));
    let cancelled = false;
    const e = request(api, key, path, paramsRef.current);
    e.subs += 1;
    e.promise.then(
      (entry) => {
        if (cancelled) return;
        setSt({ path, data: entry.data, meta: entry.meta, error: null, errKey: null, doneKey: key, valKey: null });
      },
      (err) => {
        if (cancelled || err?.code === "ERR_CANCELED" || err?.name === "CanceledError") return;
        setSt((s) => ({ ...s, error: toError(err), errKey: key, doneKey: key, valKey: null }));
      }
    );
    return () => {
      cancelled = true;
      e.subs -= 1;
      if (e.subs <= 0 && !e.keep) {
        // Abort on the next tick, not synchronously: an immediate re-subscribe (React StrictMode's dev double
        // effect, or a param flip back) then reuses this in-flight request instead of cancelling + re-issuing it.
        setTimeout(() => {
          if (e.subs <= 0 && !e.keep && inflight.get(key) === e) {
            e.ctrl.abort();
            inflight.delete(key);
          }
        }, 0);
      }
    };
  }, [api, key, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  const hit = key ? cache.get(key) : null;
  const src = hit || (st.path === path && key ? st : null);
  const data = src ? src.data : null;
  const error = key && st.errKey === key ? st.error : null;
  const isValidating = Boolean(key) && !error && (st.doneKey !== key || st.valKey === key);
  return {
    data,
    meta: src ? src.meta : null,
    loading: Boolean(key) && !hit && data === null && !error,
    error,
    reload,
    isValidating,
  };
}

/**
 * Wrap an async function (usually an api call). run(...args) resolves with fn's result,
 * or sets `error` and rethrows. Returns { run, loading, error, reset }.
 */
export function useMutation(fn) {
  const [state, setState] = useState({ loading: false, error: null });
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(async (...args) => {
    setState({ loading: true, error: null });
    try {
      const res = await fnRef.current(...args);
      if (mounted.current) setState({ loading: false, error: null });
      return res;
    } catch (err) {
      if (mounted.current) setState({ loading: false, error: toError(err) });
      throw err;
    }
  }, []);
  const reset = useCallback(() => setState({ loading: false, error: null }), []);
  return { run, loading: state.loading, error: state.error, reset };
}

/** Value that only updates after `ms` of no change (search boxes). */
export function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/**
 * URL-synced filters. `defaults` = { key: defaultValue }. Returns [values, set(patch)].
 * Writes with `replace` (no history spam); any change except to `page` resets page to 1.
 * Defaults are omitted from the URL. `page` is returned as a number when present in defaults.
 */
export function useUrlFilters(defaults) {
  const [sp, setSp] = useSearchParams();
  const defRef = useRef(defaults);
  const spKey = sp.toString();
  const values = useMemo(() => {
    const out = {};
    Object.keys(defRef.current).forEach((k) => {
      const raw = sp.get(k);
      out[k] = k === "page" ? Math.max(1, Number(raw) || 1) : raw ?? defRef.current[k];
    });
    return out;
  }, [spKey]);
  const set = useCallback(
    (patch) => {
      setSp(
        (prev) => {
          const next = new URLSearchParams(prev);
          const resetPage = !("page" in patch);
          Object.entries(patch).forEach(([k, v]) => {
            if (v === undefined || v === null || v === "" || String(v) === String(defRef.current[k])) next.delete(k);
            else next.set(k, String(v));
          });
          if (resetPage && "page" in defRef.current) next.delete("page");
          return next;
        },
        { replace: true }
      );
    },
    [setSp]
  );
  return [values, set];
}
