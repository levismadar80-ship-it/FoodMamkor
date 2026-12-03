// @ts-check
/**
 * Module:   availability-confirmed
 * Purpose:  How many Israel days ago a business confirmed its availability
 *           («עדיין נכון», MEH-2697), whether the public page shows it, and
 *           whether the dashboard asks again.
 * Does NOT: decide that a vacation that ended by itself voids the stamp: the
 *           server drops the stamp from the payload then
 *           (backend/app/services/availability_validation.py `confirmation_still_holds`).
 * Related:  lib/israel-date.js (israelToday), POST /producers/me/availability-confirm.
 * History:  MEH-2697 (decisions 3/12, under MEH-4242).
 */
import { israelToday } from "./israel-date";

/** A stamp this many days old or older is not shown on the page (Google /
 * Yelp show only a recent "updated by the business"). */
export const SHOW_FOR_DAYS = 30;
/** The dashboard asks again once the stamp is this many days old. */
export const ASK_AFTER_DAYS = 14;

const DAY_MS = 86_400_000;

/** @param {string} ymd */
function dayNumber(ymd) {
  const [year, month, day] = ymd.split("-").map(Number);
  return Date.UTC(year, month - 1, day) / DAY_MS;
}

/**
 * Whole Israel calendar days between the stamp and now; null when there is
 * no usable stamp.
 * @param {string | null | undefined} confirmedAt
 * @param {Date} now
 * @returns {number | null}
 */
export function confirmedDaysAgo(confirmedAt, now) {
  if (!confirmedAt) return null;
  const at = new Date(confirmedAt);
  if (Number.isNaN(at.getTime())) return null;
  return Math.max(0, dayNumber(israelToday(now)) - dayNumber(israelToday(at)));
}

/**
 * Days to print on the public page, or null when nothing is printed.
 * @param {string | null | undefined} confirmedAt
 * @param {Date} now
 */
export function publicConfirmedDays(confirmedAt, now) {
  const days = confirmedDaysAgo(confirmedAt, now);
  return days !== null && days < SHOW_FOR_DAYS ? days : null;
}

/**
 * Whether the dashboard asks «הזמינות עדיין נכונה?».
 * @param {string | null | undefined} confirmedAt
 * @param {Date} now
 */
export function shouldAskToConfirm(confirmedAt, now) {
  const days = confirmedDaysAgo(confirmedAt, now);
  return days === null || days >= ASK_AFTER_DAYS;
}
