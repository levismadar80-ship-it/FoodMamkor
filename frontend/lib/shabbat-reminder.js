// @ts-check
/**
 * Module:   shabbat-reminder
 * Purpose:  MEH-4871 — which orders are offered a weekly calendar entry «to
 *           order for Shabbat», and the first day that entry falls on.
 * Touches:  nothing (pure; the caller passes the clock).
 * Does NOT: build the file (lib/event-ics.js buildWeeklyIcs), hold copy, or
 *           know the business's closing time: the entry links to its page.
 *           Does NOT skip holidays: a weekly entry in her own calendar cannot.
 * Related:  app/[locale]/order/[id]/OrderShabbatReminder.jsx
 * History:  MEH-4871 (creation, 26/12/2026)
 */

import { israelToday } from "@/lib/israel-date";
import { addDays } from "@/lib/order-date";
import { israelNowParts, toMinutes } from "@/lib/order-window-status";
import { handoverOf } from "@/lib/product-orders";
import { israelWeekday } from "@/lib/product-weekdays";
import { ORDER_TAKEN_STATUSES } from "@/lib/server-lists";

const FRIDAY = 5;
const SATURDAY = 6;
const DAYS_IN_WEEK = 7;

/** Sunday to Wednesday: later is too late for most, and never on Shabbat. */
export const REMINDER_WEEKDAYS = [0, 1, 2, 3];
/** Morning, so a closing time later that day has not passed. On her own clock. */
export const REMINDER_TIME = "09:00";
export const REMINDER_MINUTES = 15;

/**
 * Is this an order for Shabbat that the business took, and that does not
 * already repeat by itself?
 * @param {any} order
 */
export function offersShabbatReminder(order) {
  if (!ORDER_TAKEN_STATUSES.includes(order.status) || order.cant_come || order.fulfilment === "shipping") return false;
  if (order.repeat && order.repeat !== "stopped") return false;
  const { start } = handoverOf(order);
  return Boolean(start) && [FRIDAY, SATURDAY].includes(israelWeekday(start));
}

/**
 * The first `weekday` after this order's handover day that is still ahead:
 * a reminder before the handover would ask for the order she already made.
 * @param {number} weekday Sunday = 0
 * @param {string} handoverStart ISO
 * @param {Date} now
 * @returns {string} "YYYY-MM-DD"
 */
export function firstReminderDate(weekday, handoverStart, now) {
  const today = israelToday(now);
  const afterHandover = addDays(israelToday(new Date(handoverStart)), 1);
  const passed = israelNowParts(now).minutes >= (toMinutes(REMINDER_TIME) ?? 0);
  const openToday = passed ? addDays(today, 1) : today;
  const from = afterHandover > openToday ? afterHandover : openToday;
  const ahead = (weekday - new Date(`${from}T00:00:00Z`).getUTCDay() + DAYS_IN_WEEK) % DAYS_IN_WEEK;
  return addDays(from, ahead);
}
