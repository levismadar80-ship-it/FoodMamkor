// @ts-check
"use client";

import { createContext, useContext, useEffect, useState } from "react";
import api from "@/lib/api";

/**
 * Module:   admin/dashboard-data
 * Purpose:  MEH-2399 — the ONE owner of `GET /admin/dashboard` for the admin
 *           shell. The layout (sidebar badges + queue filter) and the home
 *           page («מה מחכה לטיפול») read the same response; before this each
 *           fetched it, so landing on /admin cost two identical requests.
 *           The provider fetches once per admin navigation (`refreshKey` =
 *           pathname, so a count changed on one page is fresh on the next)
 *           and again after any successful admin write (MEH-2602: approving
 *           a business left the sidebar badge at its old count until reload).
 * Shape:    { data, loadError, errorDetail, retry }
 *           data        — the response body, or null (not loaded / failed)
 *           loadError   — true when the last fetch failed. MEH-2096: unknown
 *                         is not zero; consumers render "could not read".
 *           errorDetail — the backend `detail`, for the home's error line.
 *           retry       — sends the read again, for «נסו שוב» (MEH-4467).
 * Does NOT: decide what is shown — admin/queues.js and the consumers do.
 */
const AdminDashboardContext = createContext(null);

/** True for a request URL under /admin/ (relative or absolute). */
export function isAdminWrite(url) {
  if (!url) return false;
  const path = url.replace(/^https?:\/\/[^/]+/, "").replace(/^\/api(?=\/)/, "");
  return path.startsWith("/admin/");
}

/**
 * MEH-2602: a counter bumped after a successful POST/PUT/PATCH/DELETE to
 * /admin/*, so the badges follow an approve/reject on the same page. One
 * interceptor instead of a call in every queue page; writes in a burst coalesce.
 */
function useAdminWriteTick(enabled) {
  const [writeTick, setWriteTick] = useState(0);
  useEffect(() => {
    // A stubbed client (unit tests) has no interceptors; the badges then
    // simply refresh per navigation, as before.
    if (!enabled || !api.interceptors?.response) return;
    let timer = null;
    const id = api.interceptors.response.use((res) => {
      const method = (res?.config?.method || "get").toLowerCase();
      if (method !== "get" && isAdminWrite(res?.config?.url)) {
        clearTimeout(timer);
        timer = setTimeout(() => setWriteTick((n) => n + 1), 300);
      }
      return res;
    });
    return () => {
      clearTimeout(timer);
      api.interceptors.response.eject(id);
    };
  }, [enabled]);

  return writeTick;
}

const EMPTY = Object.freeze({ data: null, loadError: false, errorDetail: null, retry: () => {} });

export function AdminDashboardProvider({ enabled = true, refreshKey, children }) {
  const writeTick = useAdminWriteTick(enabled);

  // Every change of (enabled, refreshKey, writeTick) is one new request,
  // numbered here during render. A stored failure belongs to the request that
  // failed, so a retry starts without it (the home shows its loading state,
  // not an old error) with no reset inside the effect
  // (react-hooks/set-state-in-effect). `data` is kept across requests —
  // clearing it would read as "unknown" and flash every queue.
  const [request, setRequest] = useState({ enabled, refreshKey, writeTick, n: 0 });
  const [result, setResult] = useState({ n: -1, failed: false, errorDetail: null, data: null });
  if (request.enabled !== enabled || request.refreshKey !== refreshKey || request.writeTick !== writeTick) {
    setRequest({ enabled, refreshKey, writeTick, n: request.n + 1 });
    // Logged out / not an admin: drop what an earlier admin session loaded,
    // so a later login never starts from it.
    if (!enabled) setResult({ n: -1, failed: false, errorDetail: null, data: null });
  }

  const n = request.n;
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    api
      .get("/admin/dashboard")
      .then((r) => {
        if (!cancelled) setResult({ n, failed: false, errorDetail: null, data: r.data ?? null });
      })
      .catch((e) => {
        if (cancelled) return;
        // Counts stay null (no fabricated number); loadError carries the
        // distinction from a genuine zero (MEH-2096).
        setResult({ n, failed: true, errorDetail: e?.response?.data?.detail ?? null, data: null });
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, n]);

  const retry = () => setRequest((r) => ({ ...r, n: r.n + 1 }));
  const loadError = enabled && result.failed && result.n === n;
  const value = enabled
    ? { data: result.data, loadError, errorDetail: loadError ? result.errorDetail : null, retry }
    : EMPTY;

  return (
    <AdminDashboardContext.Provider value={value}>
      {children}
    </AdminDashboardContext.Provider>
  );
}

/** Read the shared /admin/dashboard state. Must sit under AdminDashboardProvider. */
export function useAdminDashboard() {
  const ctx = useContext(AdminDashboardContext);
  if (!ctx) throw new Error("useAdminDashboard must be used inside AdminDashboardProvider");
  return ctx;
}
