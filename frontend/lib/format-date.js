// @ts-check
/**
 * Module:   format-date
 * Purpose:  Locale-aware date formatting for event / experience surfaces.
 *           Single source replacing 4 duplicated formatDate helpers that
 *           hardcoded "he-IL" (so /en/* rendered Hebrew dates — MEH-753).
 * Related:  frontend/app/[locale]/events/EventsClient.jsx,
 *           frontend/app/[locale]/events/[id]/EventDetailClient.jsx,
 *           frontend/components/HomeProductCard.jsx
 * Zones:    an instant (ISO with a time) prints in Israel time
 *           (MARKET_TIME_ZONE), so the server (UTC) and the browser agree;
 *           a bare YYYY-MM-DD prints as that calendar day (UTC). MEH-4124.
 * Does NOT: handle time-of-day — callers keep their own HH:MM string
 *           slice (locale-independent), and number/price formatting stays
 *           at the call site.
 * History:  MEH-753 (creation)
 */
import { MARKET, MARKET_TIME_ZONE } from "./site-region.js"; // MEH-4443

// Relative, not @/: __tests__/format-date.test.js loads this file in plain node.
import { dateTimeFormat } from "./intl-cache.js";
import { isLocale, LANGUAGES } from "../i18n/languages.js";

// next-intl locale ("he" | "en") → BCP-47 tag for Intl.toLocaleDateString.
// "he" MUST resolve to the market tag (MARKET.locale, "he-IL" in Israel) so
// existing /he date output stays byte-identical; only the en surfaces change
// (they were Hebrew before).
// Both tags of a language are in i18n/languages.js.

/** With no month asked for, Intl prints one in digits. @param {Intl.DateTimeFormatOptions} o */
const monthInWords = (o) => ["long", "short", "narrow"].includes(o.month ?? "") || ["full", "long", "medium"].includes(o.dateStyle ?? "");

/**
 * MEH-4467: in English a date in digits is day first too. en-US printed
 * 09/03/2026 for 9 March, which a reader in Israel takes for 3 September. A
 * month in words («December 30») has no such doubt and keeps en-US.
 * @param {string | null | undefined} locale @param {Intl.DateTimeFormatOptions} options
 */
const dateTag = (locale, options) =>
  isLocale(locale) ? LANGUAGES[locale][monthInWords(options) ? "dateTag" : "digitsTag"] : null;

// Default = the event-card signature EventsClient renders for both events
// and experiences (one EntryRow since the route-as-tab merge).
/** @type {Intl.DateTimeFormatOptions} */
const DEFAULT_OPTIONS = { weekday: "long", day: "numeric", month: "long" };

/**
 * Format an ISO date string in the active locale.
 * @param {string | Date} iso - ISO date string or a Date (empty/nullish → "").
 * @param {string} locale - next-intl locale from useLocale() ("he" | "en").
 * @param {Intl.DateTimeFormatOptions} [options] - defaults to weekday/day/month long.
 * @returns {string}
 */
export function formatEventDate(iso, locale, options = DEFAULT_OPTIONS) {
  if (!iso) return "";
  try {
    // MEH-2233: a bare `YYYY-MM-DD` is a calendar day. `new Date()` reads it
    // as UTC midnight, which is the previous day west of UTC, so the server
    // (UTC) and an en-US browser disagreed during hydration. Printing it in
    // UTC gives the stored day in every zone.
    const day = typeof iso === "string" && DATE_ONLY.test(iso);
    const d = new Date(iso);
    // HOT-018 (MEH-782): a malformed-but-non-empty string yields an Invalid
    // Date, whose toLocaleDateString returns the literal "Invalid Date" (it
    // does not throw). Guard it so callers render nothing instead of garbage.
    if (Number.isNaN(d.getTime())) return "";
    // toLocaleDateString's own rule: options that name no date part get
    // year/month/day (ECMA-402 ToDateTimeOptions "date", "date"; a style
    // option counts as naming one, an undefined value does not).
    const named = ["weekday", "year", "month", "day", "dateStyle", "timeStyle"].some((k) => options[k] !== undefined);
    /** @type {Intl.DateTimeFormatOptions} */
    const opts = named ? options : { ...options, year: "numeric", month: "numeric", day: "numeric" };
    // MEH-4124 follow-up (20/12): an instant is read in Israel time, like
    // formatDate. Without a zone the server (UTC) and an Israeli browser
    // printed different days for anything written 22:00-24:00 UTC, and React
    // threw hydration error #418 on the business page's review dates.
    const timeZone = day ? "UTC" : (opts.timeZone ?? MARKET_TIME_ZONE); // guard-ok: display formatting, not a clock read
    return dateTimeFormat(dateTag(locale, opts) ?? MARKET.locale, { ...opts, timeZone }).format(d);
  } catch {
    // A Date input must still come back as a string, per @returns.
    return String(iso);
  }
}

// MEH-3060: every displayed date goes through formatDate — one Israel-time
// reading, one Invalid-Date guard, one locale mapping. Styles:
//   numeric  → 05.11.2026      (admin tables, dashboards, expiry lines)
//   dayMonth → 5 בנובמבר        (vacation return, special opening days)
//   long     → יום חמישי, 5 בנובמבר (event signature)
//   dateTime → 05.11.2026, 10:07 (admin "waiting since" tooltips)
//   monthYear → נובמבר 2026      (the «מה חדש» release list, MEH-3200)
//   dayMonthShort → 24.11       (the «המשלוח הבא» date, MEH-3485)
/** @type {Record<string, Intl.DateTimeFormatOptions>} */
const STYLES = {
  numeric: { day: "2-digit", month: "2-digit", year: "numeric" },
  dayMonth: { day: "numeric", month: "long" },
  long: DEFAULT_OPTIONS,
  // MEH-4406: a day in another year says which year (the season hub lists next December's Hanukkah in December).
  longYear: { ...DEFAULT_OPTIONS, year: "numeric" },
  dateTime: { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
  monthYear: { month: "long", year: "numeric" },
  dayMonthShort: { day: "numeric", month: "numeric" },
};
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const NOON_UTC = 12;

/**
 * @param {string|number|Date|null|undefined} value ISO instant, `YYYY-MM-DD`, epoch ms or Date.
 * @param {string} locale next-intl locale ("he" | "en") or a BCP-47 tag.
 * @param {"numeric"|"dayMonth"|"long"|"longYear"|"dateTime"|"monthYear"|"dayMonthShort"} [style]
 * @returns {string} "" for an empty or unparseable value.
 */
export function formatDate(value, locale, style = "numeric") {
  if (value === null || value === undefined || value === "") return "";
  let d;
  if (typeof value === "string" && DATE_ONLY.test(value)) {
    // A stored calendar day: pin it to noon UTC so no timezone moves it.
    const [y, m, day] = value.split("-").map(Number);
    d = new Date(Date.UTC(y, m - 1, day, NOON_UTC));
  } else {
    d = value instanceof Date ? value : new Date(value);
  }
  if (Number.isNaN(d.getTime())) return "";
  const look = STYLES[style] ?? STYLES.numeric;
  // guard-ok: display formatting of a stored date or server instant, not a clock read
  return dateTimeFormat(dateTag(locale, look) ?? locale ?? MARKET.locale, {
    ...look,
    timeZone: MARKET_TIME_ZONE, // guard-ok: display formatting, not a clock read
  }).format(d);
}

/** A billing month, "2027-03" → "מרץ 2027". @param {string} label @param {string} locale */
export const monthName = (label, locale) =>
  formatEventDate(`${label}-15T12:00:00Z`, locale, { month: "long", year: "numeric" });

/**
 * «05.03.26», or a dash when there is no date: a date cell in an admin table.
 * @param {string | null | undefined} iso
 * @param {string} locale
 */
export function shortDate(iso, locale) {
  if (!iso) return "—";
  return formatEventDate(iso, locale, { day: "2-digit", month: "2-digit", year: "2-digit" });
}
