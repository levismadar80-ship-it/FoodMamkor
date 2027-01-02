// @ts-check
/**
 * Module:   handover-options
 * Purpose:  The ways a buyer can get her order from a business — each pickup
 *           point and each delivery zone — with the next date of each, for
 *           «איך תרצו לקבל את ההזמנה?» before WhatsApp opens.
 * Touches:  nothing: a pure function of the business payload and `now`.
 * Does NOT: compute a date itself (lib/next-delivery.js does, the same rule
 *           as «האיסוף הבא» / «המשלוח הבא» on the page), write the WhatsApp
 *           text (the caller does, with its translations), or read site-order
 *           slots (services/product_order_slots.py owns those).
 * Related:  components/PickupSchedule.jsx and components/NextDeliveryLine.jsx
 *           (the same date on the page), lib/delivery-groups.js (zone_name).
 * History:  delivery days and pickup points, stage 1 (02/12/2026);
 *           MEH-4206 (a market stall is a pickup option, 03/12/2026).
 */

import { awayOf, nextDeliveryDate, daysOfRow, cutoffOfRow, sharedCutoff, upcomingOfRows } from "@/lib/next-delivery";
import { isOnVacation } from "@/lib/availability";
import { getSingleOrderCutoff } from "@/lib/order-window-status";
import { townKey, townKeys } from "@/lib/town-key";

/**
 * @typedef {{ date: string, dayIndex: number } | null} NextDate
 * @typedef {{ kind: "pickup" | "delivery", key: string, place: string | null,
 *   placeKind: "point" | "zone" | "city" | null,
 *   next: NextDate, cutoff: { dayIndex: number, close: string } | null,
 *   orderBy: { dayIndex: number, close: string } | null }} HandoverOption
 * `cutoff` is the row's own (it feeds the date); `orderBy` is the one to
 * print: the row's own, else the business window's single cutoff when the
 * rows state none, else null (rows that disagree print nothing).
 */

/** @param {any} loc */
function pointName(loc) {
  return [loc?.label, loc?.address, loc?.city].map((s) => (s || "").trim()).find(Boolean) || null;
}

/**
 * @param {any} producer
 * @param {{ now: Date, onVacation: boolean }} ctx
 * @returns {HandoverOption[]}
 */
function pickupOptions(producer, ctx) {
  return (producer?.locations || [])
    // MEH-4206: a market stall is a pickup place too; a branch is not.
    .filter((loc) => loc?.kind === "pickup" || loc?.kind === "market_stand")
    .map((loc) => {
      const cutoff = cutoffOfRow(loc);
      const days = (loc.pickup_days || []).filter(Boolean);
      return {
        kind: /** @type {const} */ ("pickup"),
        key: `pickup:${loc.id}`,
        place: pointName(loc),
        placeKind: /** @type {const} */ ("point"),
        cutoff,
        orderBy: cutoff || getSingleOrderCutoff(producer?.order_window),
        next: nextDeliveryDate({ days, orderWindow: producer?.order_window, cutoff, onVacation: ctx.onVacation, now: ctx.now, upcoming: loc.upcoming, ...awayOf(producer, ctx.now) }),
      };
    });
}

/**
 * The date and cutoffs of a group of rows, by the same rule as the page's
 * zone card (components/NationwideZones.jsx ZoneCard): the first row's days,
 * the cutoff the rows share.
 * @param {any} producer
 * @param {any[]} rows
 * @param {{ now: Date, onVacation: boolean }} ctx
 */
function nextForRows(producer, rows, ctx) {
  const cutoff = sharedCutoff(rows);
  const next = nextDeliveryDate({ days: daysOfRow(rows[0]), orderWindow: producer?.order_window, cutoff, onVacation: ctx.onVacation, now: ctx.now, upcoming: upcomingOfRows(rows), ...awayOf(producer, ctx.now) });
  const stated = rows.some((r) => cutoffOfRow(r));
  return { next, cutoff, orderBy: cutoff || (stated ? null : getSingleOrderCutoff(producer?.order_window)) };
}

/** Rows that all deliver on the same days. @param {any[]} rows */
function sameDays(rows) {
  const key = (/** @type {any} */ r) => [...daysOfRow(r)].sort().join(",");
  return rows.length > 0 && rows.every((r) => key(r) === key(rows[0]));
}

/**
 * Zones → one option each. Areas outside every zone (a nationwide business
 * whose zones are only the exceptions, services/delivery_zones.py) → the
 * buyer's own city when it is one of them, else one generic «משלוח» (a list
 * of 191 cities is not a choice).
 * @param {any} producer
 * @param {{ now: Date, onVacation: boolean, city: string | null }} ctx
 * @returns {HandoverOption[]}
 */
function deliveryOptions(producer, ctx) {
  const areas = (producer?.delivery_areas || []).filter(Boolean);
  if (areas.length === 0 && !producer?.offers_delivery) return [];
  /** @type {Map<string, any[]>} */
  const zones = new Map();
  for (const a of areas) {
    if (!a.zone_name) continue;
    zones.set(a.zone_name, [...(zones.get(a.zone_name) || []), a]);
  }
  /** @type {HandoverOption[]} */
  const out = [...zones].map(([zone, rows]) => ({
    kind: /** @type {const} */ ("delivery"),
    key: `delivery:zone:${zone}`,
    place: zone,
    placeKind: /** @type {const} */ ("zone"),
    ...nextForRows(producer, rows, ctx),
  }));
  const loose = areas.filter((a) => !a.zone_name);
  const outsideZones = loose.length > 0 || zones.size === 0 || producer?.delivery_nationwide;
  if (!outsideZones) return out;
  // Same city match as DeliveryChecker: the town's own rows, else its whole
  // town's, and none for a town the business left out.
  /** @type {any[]} */
  let mine = [];
  const leftOut = producer?.delivery_excluded_cities || []; // guard-ok: the town rule itself, row by row
  for (const key of townKeys(ctx.city)) {
    if (leftOut.some((/** @type {string} */ c) => townKey(c) === key)) return out;
    mine = loose.filter((a) => townKey(a.city) === key);
    if (mine.length > 0) break;
  }
  if (mine.length > 0) {
    out.push({ kind: "delivery", key: `delivery:city:${ctx.city}`, place: mine[0].city, placeKind: "city", ...nextForRows(producer, mine, ctx) });
  } else if (sameDays(loose)) {
    // Every city outside the zones on the same days: that date is true for all.
    out.push({ kind: "delivery", key: "delivery", place: null, placeKind: null, ...nextForRows(producer, loose, ctx) });
  } else {
    out.push({ kind: "delivery", key: "delivery", place: null, placeKind: null, next: null, cutoff: null, orderBy: null });
  }
  return out;
}

/** Soonest first; a row with no date keeps its place after the dated ones. */
/** @param {HandoverOption} a @param {HandoverOption} b */
function byDate(a, b) {
  if (a.next && b.next) return a.next.date.localeCompare(b.next.date);
  return (a.next ? 0 : 1) - (b.next ? 0 : 1);
}

/**
 * @param {any} producer - the business payload (locations, delivery_areas,
 *   order_window, availability_state)
 * @param {{ now?: Date, city?: string | null }} [opts] - `city`: the buyer's
 *   city, when the page knows it (lib/use-user-city.js)
 * @returns {HandoverOption[]}
 */
export function handoverOptions(producer, { now = new Date(), city = null } = {}) {
  const ctx = { now, city, onVacation: isOnVacation(producer) };
  return [...pickupOptions(producer, ctx), ...deliveryOptions(producer, ctx)].sort(byDate);
}
