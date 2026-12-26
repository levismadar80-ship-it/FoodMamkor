// @ts-check
/**
 * Module:   site-server-headers
 * Purpose:  Marks a backend read as made by our own server (a page render, the
 *           middleware's existence check), so the backend does not count every
 *           visitor's pages as one visitor. Vercel calls from one or two IPs;
 *           on 25/12/2026 a walk over the sitemap used up that one budget and
 *           the region, category and holiday pages answered 500 (MEH-4467).
 * Touches:  nothing; returns fetch options.
 * Does NOT: mark a visitor's /api call. middleware.js stamps those with the
 *           visitor's IP and removes this marker, so they stay per visitor.
 * Related:  backend/app/rate_limit.py public_read_key · lib/server-fetch.js ·
 *           lib/existence-lookup.js
 */
import { API_URL } from "@/lib/env";

/** Header that says who called; the backend reads it only next to the secret. */
export const EDGE_CALLER_HEADER = "x-edge-caller";
const SITE_SERVER_CALLER = "site-server";

/**
 * `init` with the marker added, for a read of our own backend. Anything else
 * (another host, a write, no secret configured) gets `init` back untouched.
 *
 * @template {RequestInit} T
 * @param {string | URL} url
 * @param {T} init
 * @returns {T}
 */
export function asSiteServer(url, init) {
  const secret = process.env.EDGE_PROXY_SECRET || "";
  // DO NOT send the secret to a host that is not our backend.
  if (!secret || !String(url).startsWith(`${API_URL}/`)) return init;
  if ((init.method || "GET").toUpperCase() !== "GET") return init;
  const headers = new Headers(init.headers);
  headers.set("x-edge-secret", secret);
  headers.set(EDGE_CALLER_HEADER, SITE_SERVER_CALLER);
  // A redirect would carry the secret on to wherever it points; none is expected.
  return { ...init, headers, redirect: "manual" };
}
