// @ts-check
/**
 * Cookie-consent storage contract — the ONE place that knows the localStorage
 * key, the accepted values and the event name (MEH-2394 reviewer note: the
 * key/values used to be duplicated across CookieBanner, the home location
 * banner (gone since MEH-3080), analytics.js and ClarityScript).
 *
 * CookieBanner.jsx writes and reads (any answer). Readers of the "all" answer
 * only: analytics.js + ClarityScript.jsx. A localStorage
 * that throws (private mode, blocked storage) reads as "no consent" — the
 * banner shows itself in that case too.
 */
const COOKIE_CONSENT_KEY = "cookieConsent";
export const COOKIE_CONSENT_EVENT = "cookie-consent";
const CONSENT_VALUES = new Set(["all", "essential"]);

/** @returns {boolean} true once the visitor answered the cookie banner. */
export function hasCookieConsent() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- cookie-consent answer; the banner it decides is a fixed overlay
    return CONSENT_VALUES.has(localStorage.getItem(COOKIE_CONSENT_KEY));
  } catch {
    // cannot read the answer: ask again, the banner shows
    return false;
  }
}

/** @returns {boolean} true only for the "all" answer — the analytics gate. */
export function hasFullCookieConsent() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- cookie-consent answer; the banner it decides is a fixed overlay
    return localStorage.getItem(COOKIE_CONSENT_KEY) === "all";
  } catch {
    // cannot read the answer: only essential cookies
    return false;
  }
}

/** Event that re-opens the cookie banner so a visitor can change her answer. */
export const COOKIE_SETTINGS_EVENT = "cookie-settings-open";

/** MEH-3196: the footer's «הגדרות עוגיות» — withdrawing is as easy as giving. */
export function openCookieSettings() {
  window.dispatchEvent(new CustomEvent(COOKIE_SETTINGS_EVENT));
}

/** Persist the answer ("all" | "essential") and notify listeners. */
export function setCookieConsent(mode) {
  // A storage that throws still gets the event: the page-level gates fire for
  // this visit, and the banner simply comes back on the next load.
  try { localStorage.setItem(COOKIE_CONSENT_KEY, mode); } catch { /* full quota: the event below still applies her answer to this visit */ }
  // MEH-2233: what lib/prehydration-flags-inline.js would set on the next
  // load, set now, so a remounted banner's pre-mount copy stays hidden.
  document.documentElement.setAttribute("data-cookie-answered", "");
  window.dispatchEvent(new CustomEvent(COOKIE_CONSENT_EVENT));
}
