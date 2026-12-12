// @ts-check
/**
 * Module:   israel-date
 * Purpose:  One owner for "what calendar day is it in Israel" on the client,
 *           so a date the UI offers is a date the server will accept.
 * Touches:  Nothing — pure Intl, no I/O, no network.
 * Does NOT: own clock-time decisions (day-of-week / hour-of-day). Those are
 *           `lib/order-window-status.js` (`israelNowParts`) and
 *           `components/OpeningHours.jsx (deleted in MEH-2810)` (`todayIndex`). This module is the
 *           *date* primitive only.
 * Related:  backend/app/utils/clock.py (`israel_today` — the server half of
 *           this same clock), frontend/lib/order-window-status.js:57 (the Intl idiom).
 * History:  MEH-1983 (creation — extracted from components/OfferBadge.jsx so
 *           the two vacation-date pickers stop using the UTC date).
 */
import { MARKET_TIME_ZONE } from "@/lib/site-region";  // MEH-4444

import { dateTimeFormat } from "@/lib/intl-cache";

const ISO_DATE_LEN = 10;
const ISRAEL_TZ = MARKET_TIME_ZONE;

/**
 * Today's date in Asia/Jerusalem as `YYYY-MM-DD`.
 *
 * NOT `new Date().toISOString().slice(0, 10)` — that is the *UTC* date, and
 * Israel runs UTC+2/+3, so for the first two-to-three hours of an Israel day
 * UTC is still on yesterday. The backend compares against `israel_today()`
 * (`backend/app/utils/clock.py`), so any client that uses the UTC date will,
 * in that window, offer the owner a date the server then rejects.
 *
 * REUSES: frontend/lib/order-window-status.js:57 — same Asia/Jerusalem Intl idiom.
 *
 * @param {Date} [now] injectable clock, so boundary cases are testable.
 * @returns {string} `YYYY-MM-DD` in Israel local terms.
 */
export function israelToday(now = new Date()) {
  return calendarDayIn(ISRAEL_TZ, now);
}

/**
 * Today's date in any IANA time zone as `YYYY-MM-DD` — the same idiom as
 * israelToday, which is this function on Asia/Jerusalem. MEH-4351: a region's
 * holiday windows are that region's calendar days (lib/site-region.js).
 *
 * @param {string} timeZone IANA zone, e.g. "Asia/Jerusalem"
 * @param {Date} [now] injectable clock
 * @returns {string}
 */
export function calendarDayIn(timeZone, now = new Date()) {
  try {
    // formatToParts, not a formatted string: it is separator-agnostic, so an
    // ICU build that renders the locale with "/" cannot silently produce a
    // value that no longer compares against an ISO date.
    const parts = dateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const get = (type) => parts.find((part) => part.type === type)?.value ?? "";
    const [year, month, day] = [get("year"), get("month"), get("day")];
    if (!year || !month || !day) return now.toISOString().slice(0, ISO_DATE_LEN);
    return `${year}-${month}-${day}`;
  } catch {
    // An environment without the zone's tz database is wrong by at
    // most one day; throwing here would take out the whole form instead.
    return now.toISOString().slice(0, ISO_DATE_LEN);
  }
}

const DAY_MS = 86_400_000;

/**
 * Whole Israel calendar days from `from` to `to` (negative when `to` is
 * earlier). Each instant is first turned into its Israel date, so a DST hour
 * never adds or drops a day. One home for the arithmetic that
 * availability-confirmed.js and AdminDraftLinkAge.jsx each had (MEH-2697).
 *
 * @param {Date} from
 * @param {Date} to
 * @returns {number}
 */
export function israelDaysBetween(from, to) {
  /** @param {string} ymd */
  const dayNumber = (ymd) => {
    const [y, m, d] = ymd.split("-").map(Number);
    return Date.UTC(y, m - 1, d) / DAY_MS;
  };
  return dayNumber(israelToday(to)) - dayNumber(israelToday(from));
}
