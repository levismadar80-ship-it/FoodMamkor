// @ts-check
/**
 * Module:   order-date
 * Purpose:  The dates «למתי?» offers on the businesses list (MEH-4074): today,
 *           tomorrow, and the last day a buyer may pick, as `YYYY-MM-DD` on the
 *           Israel clock — the form `?available_on=` takes. Also `addDays`,
 *           the one place the site adds days to a calendar date (MEH-4467).
 * Does NOT: decide who is open that day (the backend's
 *           services/available_on.py does), or print a date
 *           (lib/format-date.js).
 * Related:  backend/app/services/product_order_slots.py SLOT_HORIZON_MAX_DAYS
 *           (the same 60 days), lib/israel-date.js (the clock).
 * History:  MEH-4074 (creation)
 */

// The slot engine offers days 0..59 (order_date_filter.validate_order_date).
export const ORDER_DATE_MAX_DAYS = 59;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * `YYYY-MM-DD` plus `days`, calendar arithmetic in UTC so no clock change can
 * move it by one.
 * @param {string} isoDate @param {number} days
 */
export function addDays(isoDate, days) {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10); // guard-ok: date arithmetic on a given Israel date, not a clock read
}

/**
 * An `?available_on=` value from the URL, or "" when it is not a date this page
 * can ask for (past, too far, malformed) — the page then shows no date.
 * @param {string | null | undefined} raw @param {string} today
 */
export function readOrderDate(raw, today) {
  if (!raw || !ISO_DATE.test(raw)) return "";
  return raw >= today && raw <= addDays(today, ORDER_DATE_MAX_DAYS) ? raw : "";
}
