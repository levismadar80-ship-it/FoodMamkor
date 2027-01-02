// @ts-check
/**
 * Module:   next-delivery
 * Purpose:  The date of a business's next delivery to a city — «המשלוח הבא:
 *           יום שלישי 24.11» (MEH-3485) — from the city's delivery days and
 *           the business's weekly order window.
 * Touches:  nothing — pure, the clock is a parameter.
 * Does NOT: render or translate (components/NextDeliveryLine.jsx does), or know
 *           festivals (the server's dates do). The caller passes the dates the
 *           business marked closed and its opening day (awayOf, MEH-4821).
 * Related:  lib/order-window-status.js `getSingleOrderCutoff` (MEH-1646: a cutoff is
 *           stated only when exactly one order day is open), lib/israel-date.js.
 * History:  MEH-3485 (creation); MEH-3512 (a row's own cutoff — a pickup
 *           point's «מזמינים עד» — wins over the business order window);
 *           MEH-4166 (the server's `upcoming` dates win: they skip festivals,
 *           closed dates and vacation — backend/app/services/next_handover.py;
 *           the computation below is the fallback for a payload without them).
 *
 * The rule, as posted to Sapir 20/11:
 *   - one clear order cutoff (e.g. orders until Monday 12:00) → the first
 *     delivery day on or after the next cutoff's date. That can be today:
 *     orders until Friday 10:00 with a Friday run, read at 09:00, is today;
 *   - no cutoff, or several order days → the first delivery day from tomorrow.
 *     Never today: whether an order placed now still makes today's run is not
 *     something the data says;
 *   - no date for a city with no delivery day, or a business on vacation.
 */
import { DELIVERY_DAYS } from "@/lib/delivery-days";
import { getSingleOrderCutoff, israelNowParts, toMinutes } from "@/lib/order-window-status";
import { israelWallClockToIso } from "@/lib/dates";
import { noHandoverDates } from "@/lib/extra-hours";
import { israelToday } from "@/lib/israel-date";
import { addDays } from "@/lib/order-date";
import SHARED from "@/lib/server-constants.json";

const DAYS_IN_WEEK = 7;
// HORIZON_DAYS of backend/app/services/next_handover.py, via lib/server-constants.json.
const HORIZON_DAYS = SHARED.next_handover_horizon_days;

/**
 * Days from today (Israel) to where the search for a delivery day starts.
 * @param {{dayIndex: number, close: string} | null} cutoff
 * @param {{dayIndex: number, minutes: number}} now
 */
function searchStart(cutoff, now) {
  const close = cutoff ? toMinutes(cutoff.close) : null;
  if (!cutoff || close === null) return 1;
  const ahead = (cutoff.dayIndex - now.dayIndex + DAYS_IN_WEEK) % DAYS_IN_WEEK;
  // Today is the cutoff day but orders already closed → next week's cutoff.
  return ahead === 0 && now.minutes >= close ? DAYS_IN_WEEK : ahead;
}

/**
 * A delivery row's days: `delivery_days` when the row carries them (MEH-3484),
 * else its single `delivery_day`.
 * @param {{ delivery_day?: string | null, delivery_days?: string[] | null } | null | undefined} row
 * @returns {string[]}
 */
export function daysOfRow(row) {
  const many = (row?.delivery_days || []).filter(Boolean);
  if (many.length) return many;
  return row?.delivery_day ? [row.delivery_day] : [];
}

/**
 * MEH-3512: a row's own cutoff (`order_cutoff_day` + `order_cutoff_time`) in
 * the `{dayIndex, close}` shape getSingleOrderCutoff returns — null when the
 * row states none (or half of one), so the business order window applies.
 * @param {{ order_cutoff_day?: string | null, order_cutoff_time?: string | null } | null | undefined} row
 * @returns {{ dayIndex: number, close: string } | null}
 */
export function cutoffOfRow(row) {
  const dayIndex = DELIVERY_DAYS.indexOf(row?.order_cutoff_day || "");
  const close = row?.order_cutoff_time || "";
  if (dayIndex < 0 || toMinutes(close) === null) return null;
  return { dayIndex, close };
}

/**
 * MEH-3511: the cutoff a set of rows shares (a day group, a zone) — null when
 * any row states none or two rows differ, so the business window applies.
 * @param {Array<{ order_cutoff_day?: string | null, order_cutoff_time?: string | null }>} rows
 */
export function sharedCutoff(rows) {
  const cuts = (rows || []).map(cutoffOfRow);
  const first = cuts[0];
  if (!first) return null;
  const same = cuts.every((c) => c && c.dayIndex === first.dayIndex && c.close === first.close);
  return same ? first : null;
}

/** The Israel date of the latest cutoff on or before the day of `start`.
 * @param {string} start @param {{ dayIndex: number }} cutoff */
function cutoffDate(start, cutoff) {
  const day = new Date(start);
  const back = (israelNowParts(day).dayIndex - cutoff.dayIndex + DAYS_IN_WEEK) % DAYS_IN_WEEK;
  return addDays(israelToday(day), -back);
}

/**
 * The moment orders for the day of `start` close, or null with no cutoff.
 * @param {string} start @param {{ dayIndex: number, close: string } | null} cutoff
 * @returns {string | null}
 */
export function cutoffMoment(start, cutoff) {
  if (!cutoff || toMinutes(cutoff.close) === null) return null;
  return israelWallClockToIso(`${cutoffDate(start, cutoff)}T${cutoff.close}`);
}

/**
 * Whether orders for the day of `start` closed already: the latest cutoff on
 * or before that day has passed (backend services/order_cutoffs.py).
 * @param {string} start @param {{ dayIndex: number, close: string } | null} cutoff @param {Date} now
 */
export function cutoffPassed(start, cutoff, now) {
  const close = cutoff ? toMinutes(cutoff.close) : null;
  if (!cutoff || close === null) return false;
  const closesOn = cutoffDate(start, cutoff);
  const today = israelToday(now);
  return today > closesOn || (today === closesOn && israelNowParts(now).minutes >= close);
}

/**
 * @typedef {{ date: string, open_until: string }} UpcomingDate
 */

/**
 * MEH-4166: the first of the server's dates still open at `now`. The page is
 * cached, so the server sends a few and the browser drops the ones whose
 * cutoff has passed.
 * @param {UpcomingDate[]} upcoming
 * @param {Date} now
 * @returns {{ date: string, dayIndex: number } | null}
 */
function firstOpen(upcoming, now) {
  const hit = upcoming.find((u) => Date.parse(u.open_until) > now.getTime());
  if (!hit) return null;
  const [y, m, d] = hit.date.split("-").map(Number);
  // guard-ok: UTC weekday of a fixed calendar date, not a clock read
  return { date: hit.date, dayIndex: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

/**
 * MEH-4166: the server's dates for a group of rows (a zone, a day group), when
 * the group's date follows its first row: same cutoff as that row's own.
 * Otherwise undefined, and the group's date is computed here.
 * @param {Array<{ upcoming?: UpcomingDate[] | null, order_cutoff_day?: string | null, order_cutoff_time?: string | null }>} rows
 * @returns {UpcomingDate[] | undefined}
 */
export function upcomingOfRows(rows) {
  const first = rows?.[0];
  if (!first?.upcoming) return undefined;
  // The group uses the cutoff all rows share, else the business window; the
  // server used the first row's own, else the business window.
  return cutoffOfRow(first) === null || sharedCutoff(rows) !== null ? first.upcoming : undefined;
}

/**
 * What keeps a business from handing over on a date, out of its payload.
 * @param {any} producer @param {Date} now @returns {{ closedOn: string[], opensOn: string | null }}
 */
export const awayOf = (producer, now) => ({
  closedOn: noHandoverDates(producer ?? {}, now),
  opensOn: producer?.opening_date ?? null, // guard-ok: a coming date is compared with the opening day itself, not with today
});

/**
 * @param {{ days?: string[] | null, orderWindow?: object | null,
 *   cutoff?: { dayIndex: number, close: string } | null,
 *   onVacation?: boolean, now?: Date, upcoming?: UpcomingDate[] | null,
 *   closedOn?: string[], opensOn?: string | null }} args —
 *   `upcoming` (MEH-4166), when given, decides alone. `cutoff` (MEH-3512), when
 *   given, replaces the one derived from `orderWindow`. — `days` are bare Hebrew day
 *   names (lib/delivery-days.js); anything else is ignored.
 * @returns {{ date: string, dayIndex: number } | null} `date` is the Israel
 *   calendar day `YYYY-MM-DD`; `dayIndex` Sunday=0 … Saturday=6.
 */
export function nextDeliveryDate({ days, orderWindow = null, cutoff = null, onVacation = false, now = new Date(), upcoming = null, closedOn = [], opensOn = null }) {
  if (Array.isArray(upcoming)) return firstOpen(upcoming, now);
  if (onVacation) return null;
  const wanted = new Set((days || []).map((d) => DELIVERY_DAYS.indexOf(d)).filter((i) => i >= 0));
  if (wanted.size === 0) return null;
  const parts = israelNowParts(now);
  const today = israelToday(now);
  const from = searchStart(cutoff || getSingleOrderCutoff(orderWindow), parts);
  for (let k = from; k < from + HORIZON_DAYS; k += 1) {
    const dayIndex = (parts.dayIndex + k) % DAYS_IN_WEEK;
    const date = addDays(today, k);
    if (wanted.has(dayIndex) && !closedOn.includes(date) && !(opensOn && date < opensOn)) return { date, dayIndex };
  }
  return null;
}
