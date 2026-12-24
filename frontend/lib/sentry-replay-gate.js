// @ts-check
/**
 * Module:   sentry-replay-gate
 * Purpose:  decide when the browser may record a Sentry error replay. Two
 *           conditions, both required: the visitor accepted ALL cookies (a
 *           replay is a session recording, the same class as Clarity), and the
 *           page is not a bearer-token link (/claim/<token>,
 *           /owner-invite/<token>) — rrweb sends the URL without beforeSend.
 * Does NOT: scrub events (lib/claim-token.js) or read storage itself.
 * History:  MEH-2324 (claim-link carve-out). MEH-3193 (owner-invite + consent).
 */

/** Same pattern ClarityScript.jsx uses — one list of token paths. */
// MEH-3896: /c/<code>, the short claim link, is the same credential.
// MEH-3975: /verify-email carries the verify token and, from the claim
// page, ?claim=<code> in its query; the gate sees the path only, so the whole
// page is off.
// MEH-4783: /favorites/shared/<token>, the link to someone's saved businesses,
// also encoded in /login?redirect=… when a guest there taps a heart.
// MEH-4232: /order/<id> and /order/handover carry the token after `#`, and a
// recorder keeps the whole address, the hash included.
const TOKEN_LINK_PATH = /\/(claim|owner-invite|staff-invite|c|order)\/[^/]|(?:\/|%2F)favorites(?:\/|%2F)shared(?:\/|%2F)|\/verify-email(?:$|[/?])/i;

/**
 * @param {string} pathname  the path the tab opened on, with its query
 * @param {boolean} fullConsent  hasFullCookieConsent()
 * @returns {boolean}
 */
export function replayAllowed(pathname, fullConsent) {
  return Boolean(fullConsent) && !TOKEN_LINK_PATH.test(pathname || "");
}
