// @ts-check
/**
 * Module:   week-hours-text
 * Purpose:  A stored weekly-hours string as one line of words:
 *           «ראשון–חמישי 08:00–16:00 · שישי 08:00–14:00». Moved out of
 *           business-twin-facts.js (MEH-4784) so the map's visit route can
 *           use it without that module, which bundles both message files.
 * Does NOT: decide which hours count (lib/hours.js resolveStoreHours) or
 *           isolate the ranges for RTL (components/HoursText.jsx).
 * History:  MEH-4735 (written in business-twin-facts.js); MEH-4784 (its own file).
 */
import { DAY_KEYS, parseHours } from "./hours.js";
import { getOrderWindowRanges, ORDER_DAY_KEYS } from "./order-window-status.js";

/** @typedef {(key: string, values?: Record<string, any>) => string} T */
/** @typedef {(hhmm: string) => string} TimeText */

const DAYS = "producer.detail.order_window.days";

/** @param {{ open: string, close: string }[]} ranges @param {TimeText} [time] */
export const rangesText = (ranges, time = String) => ranges.map((r) => `${time(r.open)}–${time(r.close)}`).join(", ");

/** A weekly window (order_window shape). @param {any} window @param {T} t @param {TimeText} [time] */
export function weekWindowText(window, t, time) {
  const day = (/** @type {number} */ i) => t(`${DAYS}.${DAY_KEYS[i]}`);
  return getOrderWindowRanges(window)
    .map((r) => `${r.fromDay === r.toDay ? day(r.fromDay) : `${day(r.fromDay)}–${day(r.toDay)}`} ${rangesText(r.ranges, time)}`)
    .join(" · ");
}

/** The parsed-hours map (day index → ranges) in the order_window shape. @param {any} map */
const asWindow = (map) =>
  map ? Object.fromEntries(Object.entries(map).map(([day, ranges]) => [ORDER_DAY_KEYS[Number(day)], ranges])) : null;

/**
 * A stored hours string as text; one no grammar reads is shown as typed. So is
 * one that runs past midnight: the day table drops that range, and a day that
 * is open would silently go missing.
 * @param {string} raw @param {T} t @param {TimeText} [time]
 */
export const weekHoursText = (raw, t, time) => {
  const pastMidnight = Object.values(parseHours(raw, { allowOvernight: true }) ?? {}).flat().some((r) => r.close <= r.open);
  return (!pastMidnight && weekWindowText(asWindow(parseHours(raw)), t, time)) || raw.trim();
};
