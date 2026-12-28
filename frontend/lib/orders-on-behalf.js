// @ts-check
/**
 * Module:   orders-on-behalf
 * Purpose:  The admin's «הזמנות מהאתר בשם בית העסק» panel edits one pickup
 *           range (days + from/to) — these turn the business's saved week into
 *           that range and back into the week the PUT replaces.
 * Does NOT: touch a delivery window: those are carried over as they are, so
 *           the admin's save never drops the owner's delivery hours.
 * Related:  components/admin/AdminOrdersOnBehalfPanel.jsx,
 *           backend/app/routers/admin_order_on_behalf.py (the PUT's `week`).
 * History:  MEH-4022 (creation).
 */

const PICKUP = "pickup";
// Irit's hours (29/11): a starting point, the admin changes them.
const DEFAULT_FROM = "09:00";
const DEFAULT_TO = "20:00";
const HHMM_LENGTH = 5;

/** @typedef {{ weekday: number, start_time: string, end_time: string, fulfilment: string, location_id?: string | null, zone_name?: string | null }} OrderWindow */
/** @typedef {{ days: number[], from: string, to: string }} PickupRange */

/** "09:00:00" → "09:00". @param {string} time */
const clockOf = (time) => time.slice(0, HHMM_LENGTH);

/**
 * The saved pickup windows as one range: their days, and the first window's
 * hours. No pickup window → no days and the default hours.
 * @param {OrderWindow[]} windows
 * @returns {PickupRange}
 */
export function pickupRange(windows) {
  // MEH-4187: a point's own hours are not the shared week.
  const pickup = windows.filter((w) => w.fulfilment === PICKUP && !w.location_id);
  if (pickup.length === 0) return { days: [], from: DEFAULT_FROM, to: DEFAULT_TO };
  const days = [...new Set(pickup.map((w) => w.weekday))].sort((a, b) => a - b);
  return { days, from: clockOf(pickup[0].start_time), to: clockOf(pickup[0].end_time) };
}

/**
 * The week the PUT sends: every delivery window as saved, plus one pickup
 * window a chosen day.
 * @param {OrderWindow[]} windows
 * @param {PickupRange} range
 * @returns {OrderWindow[]}
 */
export function weekWithPickup(windows, range) {
  const kept = windows
    .filter((w) => w.fulfilment !== PICKUP || w.location_id)
    .map((w) => ({ ...w, start_time: clockOf(w.start_time), end_time: clockOf(w.end_time) }));
  const pickup = [...range.days]
    .sort((a, b) => a - b)
    .map((weekday) => ({ weekday, start_time: range.from, end_time: range.to, fulfilment: PICKUP }));
  return [...kept, ...pickup];
}
