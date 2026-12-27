// @ts-check
/**
 * Module:   business-host
 * Purpose:  business.<site domain> is a short address for business owners, not
 *           a second site (Sapir, 23/12/2026). A page request on it is sent to
 *           the main domain: the bare address opens /join, any other path
 *           keeps itself.
 * Does NOT: serve pages or hold a session. The sign-in lives per host
 *           (localStorage + host-only cookies), so the owner dashboard stays on
 *           the main domain; two hosts would mean two sign-ins.
 * Related:  middleware.js, lib/admin-host.js (shares hostOf and MAIN_ORIGIN).
 */
import { MARKET } from "./site-region";
import { splitLocale } from "../i18n/languages.js";

const BUSINESS_HOST = `business.${MARKET.siteDomain}`;
export const MAIN_ORIGIN = `https://${MARKET.siteDomain}`;

/** The host without case or port. @param {string | null} hostHeader */
export const hostOf = (hostHeader) => (hostHeader || "").toLowerCase().replace(/:\d+$/, "");

/**
 * Where a request on the business address goes, or null on any other host.
 * The origin is a constant, never read from the request, so a crafted Host
 * header or path cannot send a visitor to another site.
 * @param {string | null} hostHeader
 * @param {string} pathname
 * @param {string} search
 * @returns {string | null}
 */
export function businessHostTarget(hostHeader, pathname, search) {
  if (hostOf(hostHeader) !== BUSINESS_HOST) return null;
  // The bare address, in any language, opens the page for businesses.
  const { bare, prefix } = splitLocale(pathname);
  return `${MAIN_ORIGIN}${bare === "/" ? `${prefix}/join` : pathname}${search}`;
}
