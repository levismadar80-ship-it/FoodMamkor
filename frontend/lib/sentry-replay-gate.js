// @ts-check
/**
 * Module:   sentry-replay-gate
 * Purpose:  decide when the browser may record a Sentry error replay. Two
 *           conditions, both required: the visitor accepted ALL cookies (a
 *           replay is a session recording, the same class as Clarity), and the
 *           page is not a bearer-token link (`carriesToken`, claim-token.js)
 *           — rrweb sends the URL without beforeSend.
 * Does NOT: scrub events (lib/claim-token.js) or read storage itself.
 * History:  MEH-2324 (claim-link carve-out). MEH-3193 (owner-invite + consent).
 */

import { carriesToken } from "./claim-token";

/**
 * @param {string} pathname  the path the tab opened on, with its query
 * @param {boolean} fullConsent  hasFullCookieConsent()
 * @returns {boolean}
 */
export function replayAllowed(pathname, fullConsent) {
  return Boolean(fullConsent) && !carriesToken(pathname);
}
