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
import { getOrderWindowStatus, ORDER_DAY_KEYS } from "./order-window-status.js";
import { isOnVacation } from "./availability.js";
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
 * Is today a date the owner marked closed in «שעות מיוחדות»?
 * @param {any} specialHours
 * @param {Date} now
 */
function closedToday(specialHours, now) {
  const today = specialHours?.[israelToday(now)];
  return Boolean(today) && Array.isArray(today.ranges) && today.ranges.length === 0;
}

/**
 * One service: open at `now`? A 24/7 service is open unless today is marked
 * closed; a scheduled one uses the order-window clock, which already applies
 * today's special hours.
 * @param {{always_open: boolean, hours: any}} item
 * @param {any} specialHours
 * @param {Date} now
 */
function itemOpen(item, specialHours, now) {
  if (item.always_open) return !closedToday(specialHours, now);
  const status = getOrderWindowStatus(item.hours, now, specialHours);
  return status?.state === "open" || status?.state === "closing_soon";
}

/**
 * The first extra service open at `now`, or null. Vacation wins: a business on
 * vacation shows no open service (the same rule as the site chat,
 * services/chat_business_context.py).
 * @param {any} producer
 * @param {Date} [now]
 */
export function openExtraService(producer, now = new Date()) {
  if (isOnVacation(producer)) return null;
  return extraHoursOf(producer).find((item) => itemOpen(item, producer?.special_hours, now)) ?? null;
}
