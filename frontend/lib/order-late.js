// @ts-check
/**
 * Module:   order-late
 * Purpose:  «מתעכבים?» on a confirmed order: who gets it, the new hour each
 *           choice gives, and the call that saves it.
 * Touches:  POST /producers/me/product-orders/{id}/late
 * Does NOT: decide whether the hour is allowed: the server does (same day,
 *           later than now set, not on a rest hour) and says why in Hebrew.
 * Related:  components/dashboard/orders/OrderLate.jsx,
 *           backend/app/services/product_order_late.py
 * History:  MEH-4035 (creation)
 */

import api from "@/lib/api";
import { handoverOf, hasNoHour, hhmm, israelDay, rangeEnds } from "@/lib/product-orders";

const LATE_MINUTES = /** @type {const} */ ([15, 30, 60]);

const MINUTE_MS = 60_000;
const DAY_MINUTES = 24 * 60;
const STEP = 5;

/** @param {string} clock "HH:MM" */
const minutesOf = (clock) => {
  const [hours, minutes] = clock.split(":").map(Number);
  return hours * 60 + minutes;
};

/** @param {number} minutes of the day @returns {string} "HH:MM" */
const clockAt = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/**
 * A confirmed order with an hour, until its day is over.
 * @param {any} order @param {Date} [now]
 */
export function canMarkLate(order, now = new Date()) {
  if (order.status !== "confirmed" || hasNoHour(order)) return false;
  return (israelDay(handoverOf(order).start) ?? "") >= (israelDay(now.toISOString()) ?? "");
}

/**
 * The window that starts at `starts`, as long as the one it replaces.
 * @param {any} order @param {string} starts "HH:MM"
 * @returns {{ start: string, end: string }}
 */
export function lateWindow(order, starts) {
  const { start, end } = handoverOf(order);
  const shift = (minutesOf(starts) - minutesOf(hhmm(start))) * MINUTE_MS;
  return {
    start: new Date(new Date(start).getTime() + shift).toISOString(),
    end: new Date(new Date(end).getTime() + shift).toISOString(),
  };
}

/**
 * The hours the ready choices give: from the hour that was set, or from now
 * when that hour has passed. One that would run past midnight is left out.
 * @param {any} order @param {Date} [now]
 * @returns {{ minutes: number, starts: string }[]}
 */
export function lateChoices(order, now = new Date()) {
  const { start, end } = handoverOf(order);
  const set = minutesOf(hhmm(start));
  const length = (new Date(end).getTime() - new Date(start).getTime()) / MINUTE_MS;
  const iso = now.toISOString();
  const passed = israelDay(start) === israelDay(iso) ? Math.ceil(minutesOf(hhmm(iso)) / STEP) * STEP : 0;
  const from = Math.max(set, passed);
  return LATE_MINUTES.map((minutes) => ({ minutes, at: from + minutes }))
    .filter(({ at }) => at < DAY_MINUTES && at + length <= DAY_MINUTES)
    .map(({ minutes, at }) => ({ minutes, starts: clockAt(at) }));
}

/** The hour the customer was first given: the one before any delay. @param {any} order @returns {{ start: string, end: string }} */
export const firstHour = (order) => order.late_from ?? handoverOf(order);

/** «10:30–11:30», one left-to-right run. @param {{ start: string, end: string }} hours */
export const hoursText = ({ start, end }) => {
  const { from, until } = rangeEnds(start, end);
  // U+2060: the hours never break in the middle.
  return `${from}–\u2060${until}`;
};

/** @param {any} order @param {string} starts "HH:MM" */
export const isLater = (order, starts) => minutesOf(starts) > minutesOf(hhmm(handoverOf(order).start));

/** @param {string} orderId @param {string} starts "HH:MM" @returns {Promise<any>} the updated order */
export async function markLate(orderId, starts) {
  const { data } = await api.post(`/producers/me/product-orders/${orderId}/late`, { starts });
  return data;
}
