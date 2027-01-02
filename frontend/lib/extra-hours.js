// @ts-check
/**
 * Module:   extra-hours
 * Purpose:  «שעות נוספות» (MEH-4563, Google's «More hours»): read and convert
 *           `producer.extra_hours`, and answer "which extra service is open
 *           right now" for the search card and the business page.
 * Does NOT: decide the business's own status (lib/order-window-status.js,
 *           order-status.js), and is NOT read by the «פתוח עכשיו» / «פתוח
 *           בשבת» filters: a 24/7 fridge does not make the business open
 *           (decided on MEH-4563).
 * Related:  backend/app/schemas/schemas.py `_extra_hours_validator` (the shape),
 *           edit/ExtraHoursEditor.jsx (the editor), LocationHoursField.jsx (the
 *           day rows, which speak the opening-hours string).
 * History:  MEH-4563 (creation).
 *
 * Shape: [{ kind: "self_service", always_open: boolean,
 *           hours: { sunday: [{ open, close }], ... } | null }]
 */

import { DAY_ABBR, parseHours } from "./hours.js";
import { getOrderWindowStatus, getUpcomingSpecialDates, ORDER_DAY_KEYS } from "./order-window-status.js";
import { isOnVacation, isOpeningSoon } from "./availability.js";
import { israelToday } from "./israel-date.js";
import SHARED from "./server-constants.json";

/** The kinds the backend accepts (schemas.EXTRA_HOURS_KINDS), in select order. */
export const EXTRA_HOURS_KINDS = Object.freeze(/** @type {string[]} */ (SHARED.extra_hours_kinds));

/**
 * The stored list, keeping only entries this client can read.
 * @param {any} producer
 * @returns {Array<{kind: string, always_open: boolean, hours: any}>}
 */
export function extraHoursOf(producer) {
  const raw = producer?.extra_hours;
  if (!Array.isArray(raw)) return [];
  return raw.filter((item) => item && EXTRA_HOURS_KINDS.includes(item.kind));
}

/**
 * The order_window-shaped dict → the opening-hours string LocationHoursField
 * edits ("Sun 08:00-16:00, Mon 08:00-16:00"). Days without ranges are left out.
 * @param {any} hours
 * @returns {string}
 */
export function extraHoursToString(hours) {
  if (!hours || typeof hours !== "object") return "";
  return ORDER_DAY_KEYS.map((key, i) => {
    const ranges = Array.isArray(hours[key]) ? hours[key] : [];
    if (ranges.length === 0) return null;
    return `${DAY_ABBR[i]} ${ranges.map((r) => `${r.open}-${r.close}`).join(" ")}`;
  })
    .filter(Boolean)
    .join(", ");
}

/**
 * The opening-hours string → the order_window-shaped dict the backend stores,
 * or null when no day is open.
 * @param {string} text
 * @returns {Record<string, Array<{open: string, close: string}>> | null}
 */
export function stringToExtraHours(text) {
  const map = parseHours(text);
  if (!map) return null;
  /** @type {Record<string, Array<{open: string, close: string}>>} */
  const out = {};
  for (const [day, ranges] of Object.entries(map)) {
    out[ORDER_DAY_KEYS[Number(day)]] = ranges.map((r) => ({ open: r.open, close: r.close }));
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Is today a date the owner marked closed in «שעות מיוחדות»? The shop's own
 * open line asks it too (lib/store-open-status.js).
 * @param {any} specialHours
 * @param {Date} now
 */
export const closedToday = (specialHours, now) => closedDates({ special_hours: specialHours }, now).includes(israelToday(now));

/**
 * The dates with no delivery and no pickup: every closed one, also where the
 * shop keeps its usual hours (the server's closed_days).
 * @param {{ special_hours?: any }} producer @param {Date} now @returns {string[]}
 */
export const noHandoverDates = (producer, now) =>
  getUpcomingSpecialDates(producer.special_hours, now).filter((day) => day.closed).map((day) => day.date);

/**
 * The dates marked closed, from today on, in order. A date «שעות רגילות בחג»
 * that takes no orders is not one: the shop keeps the hours of its week.
 * @param {{ special_hours?: any }} producer @param {Date} now @returns {string[]}
 */
export const closedDates = (producer, now) =>
  getUpcomingSpecialDates(producer.special_hours, now).filter((day) => day.closed && !day.asUsual).map((day) => day.date);

/**
 * One service: open at `now`? A date the owner marked closed in «שעות
 * מיוחדות» closes every service. Other special hours are the BUSINESS's
 * hours of that day, not the service's, so they are not applied: a kitchen
 * open 18:00–22:00 keeps its own hours on a day the shop opens 10:00–12:00.
 * Returns the test for one service, `(item) => boolean`.
 * @param {any} producer
 * @param {Date} now
 * @returns {(item: {always_open: boolean, hours: any}) => boolean}
 */
export function extraOpenAt(producer, now) {
  // Train 8: a business not open yet («נפתח ב־…», MEH-4571) shows no open
  // service either, on the card and on its page alike.
  const shut =
    isOnVacation(producer) ||
    isOpeningSoon(producer, israelToday(now)) ||
    closedToday(producer?.special_hours, now);
  return (item) => {
    if (shut) return false;
    if (item.always_open) return true;
    const status = getOrderWindowStatus(item.hours, now, null);
    return status?.state === "open" || status?.state === "closing_soon";
  };
}

/**
 * The first extra service open at `now`, or null. Vacation and a future
 * opening date win: such a business shows no open service.
 * @param {any} producer
 * @param {Date} [now]
 */
export function openExtraService(producer, now = new Date()) {
  return extraHoursOf(producer).find(extraOpenAt(producer, now)) ?? null;
}
