// @ts-check

/**
 * Module:   own-page-link
 * Purpose:  Tell whether a link the owner typed points back at Mehamakor, so
 *           the dashboard can warn before save.
 * Does NOT: block the save: the server does (backend/app/services/own_page_link.py,
 *           same host rule), and only for a value that changed.
 * History:  MEH-3999 (creation).
 */

import { MARKET } from "./site-region.js"; // MEH-4443

const MEHAMAKOR_HOSTS = [MARKET.siteDomain, "mehamakor.online"];

/**
 * @param {string | null | undefined} value
 * @returns {boolean} true when the host is Mehamakor or one of its subdomains.
 */
export function isMehamakorLink(value) {
  const raw = (value || "").trim();
  if (!raw) return false;
  let host = "";
  try {
    host = new URL(raw.includes("://") ? raw : `https://${raw}`).hostname.toLowerCase();
  } catch {
    // not a URL: not her own page
    return false;
  }
  return MEHAMAKOR_HOSTS.some((own) => host === own || host.endsWith(`.${own}`));
}
