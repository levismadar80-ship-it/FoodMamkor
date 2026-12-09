// @ts-check
/**
 * Module:   intl-cache
 * Purpose:  One Intl.DateTimeFormat per (locale, options), built once and
 *           reused, so a list that formats a date per card does not build a
 *           new formatter per call.
 * Why:      Building a formatter loads ICU data for the locale and time zone;
 *           formatting with a built one is cheap. MDN: «When formatting large
 *           numbers of dates, it is better to create an Intl.DateTimeFormat
 *           object and use its format() property» (Date.toLocaleDateString,
 *           Performance). Measured 09/12 (MEH-4167): Back to /producers built
 *           282 formatters (258 from israel-date's calendarDayIn), which on
 *           Safari held the page's first frame after a swipe Back.
 * Does NOT: cache a formatter whose constructor threw (an unknown time zone
 *           throws again on the next call, as before); format anything.
 * Related:  lib/israel-date.js, lib/order-window-status.js, lib/format-date.js
 *           (callers); scripts/ios-sim/swipe_host.py (the measurement).
 * History:  MEH-4167 (creation, 09/12).
 */

/** @type {Map<string, Intl.DateTimeFormat>} */
const formatters = new Map();

/**
 * @param {string | undefined} locale
 * @param {Intl.DateTimeFormatOptions} [options]
 * @returns {Intl.DateTimeFormat}
 */
export function dateTimeFormat(locale, options = {}) {
  const key = `${locale ?? ""}|${JSON.stringify(options)}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, options);
    formatters.set(key, formatter);
  }
  return formatter;
}
