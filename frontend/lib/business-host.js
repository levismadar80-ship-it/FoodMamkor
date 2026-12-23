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
 * Related:  middleware.js (the only caller).
 */
import { MARKET } from "./site-region";

const BUSINESS_HOST = `business.${MARKET.siteDomain}`;
const MAIN_ORIGIN = `https://${MARKET.siteDomain}`;

/** What the bare address opens, per locale prefix. @type {Record<string, string>} */
const LANDING = { "/": "/join", "/he": "/join", "/en": "/en/join" };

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
  const host = (hostHeader || "").toLowerCase().replace(/:\d+$/, "");
  if (host !== BUSINESS_HOST) return null;
  return `${MAIN_ORIGIN}${LANDING[pathname] ?? pathname}${search}`;
}
