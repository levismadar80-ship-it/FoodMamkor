// @ts-check
/**
 * Module:   intl-cache
 * Purpose:  One Intl formatter (date, number, list, collator) per (locale,
 *           options), built once and reused, so a list that formats a date or
 *           a price per card does not build a new formatter per call.
 * Why:      Building a formatter loads ICU data for the locale and time zone;
 *           formatting with a built one is cheap. MDN: «When formatting large
 *           numbers of dates, it is better to create an Intl.DateTimeFormat
 *           object and use its format() property» (Date.toLocaleDateString,
 *           Performance). Measured 09/12 (MEH-4167): Back to /producers built
 *           282 formatters (258 from israel-date's calendarDayIn), which on
 *           Safari held the page's first frame after a swipe Back. WebKit
 *           measured the same cost in JavaScriptCore: 10,000 toLocaleString
 *           calls 3-4 s vs ~66 ms in V8, 80-90% of it locale lookup
 *           (bugs.webkit.org 213454). `toLocaleString(locale, …)` and
 *           `localeCompare(b, locale)` build one per call too.
 *           A locale that is not a language tag («.well-known», «api_v1»: the
 *           first segment of a scanner's or an AI tool's URL, which reaches the
 *           page as params.locale while the layout answers 404) formats in the
 *           market's locale instead of throwing. Before, five pages answered 500
 *           there (MEH-4467, 23/12).
 * Does NOT: cache a formatter whose constructor threw (an unknown time zone
 *           throws again on the next call, as before); format anything.
 * Related:  lib/israel-date.js, lib/order-window-status.js, lib/format-date.js
 *           (callers); scripts/ios-sim/swipe_host.py (the measurement).
 * History:  MEH-4167 (creation, 09/12).
 */
import { MARKET } from "./site-region.js";

/**
 * The locale, or the market's own when it is not a valid language tag. Asked
 * only when a formatter is built, so a cached read costs nothing more.
 * @param {string | undefined} locale
 * @returns {string | undefined}
 */
function validLocale(locale) {
  if (locale === undefined) return locale;
  try {
    Intl.getCanonicalLocales(locale);
    return locale;
  } catch {
    return MARKET.locale;
  }
}

// The locale can come from a visitor's URL, so the store is capped: past this
// it starts over. The site itself uses a few dozen keys.
const MAX_FORMATTERS = 500;

/** @type {Map<string, unknown>} */
const formatters = new Map();

/**
 * @template T
 * @param {string} kind
 * @param {() => T} build
 * @param {string | undefined} locale
 * @param {object} options
 * @returns {T}
 */
function cached(kind, build, locale, options) {
  const key = `${kind}|${locale ?? ""}|${JSON.stringify(options)}`;
  let formatter = /** @type {T | undefined} */ (formatters.get(key));
  if (!formatter) {
    formatter = build();
    if (formatters.size >= MAX_FORMATTERS) formatters.clear();
    formatters.set(key, formatter);
  }
  return formatter;
}

/**
 * @param {string | undefined} locale
 * @param {Intl.DateTimeFormatOptions} [options]
 * @returns {Intl.DateTimeFormat}
 */
export function dateTimeFormat(locale, options = {}) {
  // eslint-disable-next-line no-restricted-syntax -- the one place a formatter is built, once per key
  return cached("date", () => new Intl.DateTimeFormat(validLocale(locale), options), locale, options);
}

/**
 * @param {string | undefined} locale
 * @param {Intl.NumberFormatOptions} [options]
 * @returns {Intl.NumberFormat}
 */
export function numberFormat(locale, options = {}) {
  // eslint-disable-next-line no-restricted-syntax -- the one place a formatter is built, once per key
  return cached("number", () => new Intl.NumberFormat(validLocale(locale), options), locale, options);
}

/**
 * @param {string | undefined} locale
 * @param {Intl.ListFormatOptions} [options]
 * @returns {Intl.ListFormat}
 */
export function listFormat(locale, options = {}) {
  // eslint-disable-next-line no-restricted-syntax -- the one place a formatter is built, once per key
  return cached("list", () => new Intl.ListFormat(validLocale(locale), options), locale, options);
}

/**
 * `collator(locale).compare(a, b)` is `a.localeCompare(b, locale)` without a
 * new collator per comparison (a sort makes n·log n of them).
 * @param {string | undefined} locale
 * @param {Intl.CollatorOptions} [options]
 * @returns {Intl.Collator}
 */
export function collator(locale, options = {}) {
  // eslint-disable-next-line no-restricted-syntax -- the one place a formatter is built, once per key
  return cached("collator", () => new Intl.Collator(validLocale(locale), options), locale, options);
}
