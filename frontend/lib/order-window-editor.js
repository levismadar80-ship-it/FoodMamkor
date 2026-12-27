// @ts-check
/**
 * Module:   order-window-editor
 * Purpose:  Convert between the backend `producers.order_window` JSONB shape
 *           ({"sunday": {open, close}, …}) and the 7-row editor model the
 *           dashboard renders, plus the client-side mirror of the backend's
 *           close>open rule.
 * Does NOT: derive "open now" — that is the public page's job (MEH-1546,
 *           lib/order-window-status status helper). Nothing here reads the clock.
 * Related:  frontend/lib/hours-serialize.js (same day-row model for the
 *           free-text opening_hours axis; that one serializes to a string, this
 *           one to a JSON object) · lib/day-ranges.js (the rules both share),
 *           backend/app/schemas/schemas.py:16 (_order_window_validator — the
 *           authority these rules mirror).
 * History:  MEH-1544 — dashboard order-window editor (chunk 2/3).
 */

import { dayRangeRules } from "@/lib/day-ranges";
import SHARED from "@/lib/server-constants.json";

// Storage keys, index-aligned with lib/hours.js DAY_KEYS (sun…sat) so a row
// index means the same weekday on both axes. The backend accepts any subset of
// these seven; a day absent = orders closed that day.
// REUSES: backend/app/schemas/schemas.py:22 (_ORDER_WINDOW_DAYS) — same order.

export const ORDER_WINDOW_DAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

const DEFAULT_ORDER_OPEN = "09:00";
const DEFAULT_ORDER_CLOSE = "14:00";

// Zero-padded 24h — mirrors the backend regex so the client rejects the same
// strings the API would 422 on. `<input type="time">` already emits this shape;
// the guard matters for a value loaded from an older/hand-edited record.
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * MEH-1869: a day carries a LIST of ranges (morning + evening — the lunch
 * break, and Friday/מוצ"ש). Capped so the editor stays a form, not a
 * scheduler. MAX_ORDER_RANGES_PER_DAY in backend schemas.py, via lib/server-constants.json.
 */
export const MAX_ORDER_RANGES_PER_DAY = SHARED.max_order_ranges_per_day;

/** A single editor range carrying the defaults. */
export function emptyOrderRange() {
  return { from: DEFAULT_ORDER_OPEN, to: DEFAULT_ORDER_CLOSE };
}

/** The «+» of a day, whether it is offered, and what is wrong with a day (lib/day-ranges.js). */
export const {
  nextRange: nextOrderRange,
  canAddRange: canAddOrderRange,
  dayIssues: orderDayIssues,
} = dayRangeRules({ max: MAX_ORDER_RANGES_PER_DAY, clock: HHMM, firstRange: emptyOrderRange });

/** A closed row carrying one default range, so toggling it on is one click. */
export function emptyOrderDay() {
  return { open: false, ranges: [emptyOrderRange()] };
}

/**
 * order_window object → 7 editor rows. `null`/`undefined`/`{}` (the
 * feature-unused state) yields seven closed rows. Unknown day keys and
 * malformed times are ignored rather than thrown — a corrupt stored value
 * should still open an editable form, not blank the dashboard.
 *
 * MEH-1869: accepts BOTH stored shapes. A legacy single `{open, close}` dict
 * is read as a one-range day, so a row written before the cutover prefills
 * exactly as it always did.
 */
export function daysFromOrderWindow(orderWindow) {
  return ORDER_WINDOW_DAYS.map((key) => {
    const entry = orderWindow?.[key];
    if (!entry) return emptyOrderDay();
    const list = Array.isArray(entry) ? entry : [entry];
    const ranges = list
      .filter((r) => HHMM.test(r?.open ?? "") && HHMM.test(r?.close ?? ""))
      .slice(0, MAX_ORDER_RANGES_PER_DAY)
      .map((r) => ({ from: r.open, to: r.close }));
    if (ranges.length === 0) return emptyOrderDay();
    return { open: true, ranges };
  });
}

/**
 * 7 editor rows → the order_window payload. Returns `null` when no day is
 * open, which is exactly the "clear the field" body the backend expects
 * (explicit null clears; see producer_me PUT).
 *
 * MEH-1869: always writes the LIST shape, including for a single range.
 */
export function serializeOrderWindow(days) {
  const out = {};
  days.forEach((day, i) => {
    if (!day?.open || !day.ranges?.length) return;
    out[ORDER_WINDOW_DAYS[i]] = day.ranges.map((r) => ({ open: r.from, close: r.to }));
  });
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * Indices of open rows that the backend would reject — the client mirror of
 * `_order_window_validator`. String compare is valid because both values are
 * zero-padded HH:MM. A malformed time also counts as invalid so the row is
 * flagged before the API rejects it.
 *
 * A row is bad when ANY of: no ranges; more than the cap; a range whose close
 * is not strictly after its open; or two ranges that overlap or are out of
 * order. The last two are one comparison — a range starting before the
 * previous one ended is unrepresentable either way. Adjacency (13:00 → 13:00)
 * is allowed, matching the backend.
 */
export function invalidOrderDayIndices(days) {
  return orderDayIssues(days).map((issue) => issue.index);
}

