// @ts-check
/**
 * Module:   admin-host
 * Purpose:  admin.<site domain> serves the admin screens and nothing else
 *           (Sapir, 23/12/2026). Its sign-in is its own: the session is per
 *           host (localStorage + host-only cookies), so a script that runs on
 *           the public site cannot read the admin's token kept here.
 * Does NOT: decide who is an admin. The backend does, on every /admin call.
 * Related:  middleware.js, lib/business-host.js, login/LoginClient.jsx,
 *           docs/DEPLOYMENT.md (the order of the settings).
 */
import { hostOf, MAIN_ORIGIN } from "./business-host";
import { isOwnerPreview } from "./owner-preview";
import { MARKET, siteHost } from "./site-region";
import { splitLocale } from "../i18n/languages.js";

const ADMIN_HOST = siteHost("admin");
const ADMIN_ORIGIN = `https://${ADMIN_HOST}`;
const MAIN_HOSTS = new Set([MARKET.siteDomain, `www.${MARKET.siteDomain}`]);

/**
 * false: /admin works on both hosts. true: the main domain sends /admin to the
 * admin host. Turn it on only after signing in on the admin host works on
 * production, passkey included; before that it would lock the admin out.
 */
export const ADMIN_MOVED = false;

// What the admin host serves besides /admin: the sign-in screens it needs.
const SIGN_IN_PATHS = new Set(["/login", "/forgot-password", "/reset-password"]);
// A pending workshop or group buy, or a hidden test business, opens only with the admin's own token, which
// lives on this host (lib/owner-preview.js).
const PREVIEW_PATH = /^\/(?:experiences|group-buys|producer)\/[^/]+$/;

/** @param {string} path without a locale prefix */
const isAdminPath = (path) => path === "/admin" || path.startsWith("/admin/");

/**
 * What to do with a page request.
 * @param {string | null} hostHeader
 * @param {string} pathname
 * @param {string} search
 * @param {boolean} [moved] ADMIN_MOVED; a parameter so both states are tested
 * @returns {{ redirect: string } | { serve: true } | null} null: not ours
 */
export function adminHostRoute(hostHeader, pathname, search, moved = ADMIN_MOVED) {
  const host = hostOf(hostHeader);
  const path = splitLocale(pathname).bare;
  if (host !== ADMIN_HOST) {
    if (!moved || !MAIN_HOSTS.has(host) || !isAdminPath(path)) return null;
    return { redirect: `${ADMIN_ORIGIN}${pathname}${search}` };
  }
  if (path === "/") {
    return { redirect: `${ADMIN_ORIGIN}${splitLocale(pathname).prefix}/admin` };
  }
  if (isAdminPath(path) || SIGN_IN_PATHS.has(path)) return { serve: true };
  if (PREVIEW_PATH.test(path) && isOwnerPreview(new URLSearchParams(search))) return { serve: true };
  return { redirect: `${MAIN_ORIGIN}${pathname}${search}` };
}

/** Browser only: is this page open on the admin host? */
export function onAdminHost() {
  return typeof window !== "undefined" && hostOf(window.location.host) === ADMIN_HOST;
}

/** Browser only: the public home page; on the admin host "/" is the admin itself. */
export const publicHome = () => (onAdminHost() ? MAIN_ORIGIN : "/");

/**
 * Browser only: the origin of the public site, for a link the admin sends to a
 * business. The same as the page's own origin everywhere but the admin host.
 */
export function publicOrigin() {
  return onAdminHost() ? MAIN_ORIGIN : window.location.origin;
}
