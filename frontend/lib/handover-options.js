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
 * History:  delivery days and pickup points, stage 1 (02/12/2026).
 */

import { nextDeliveryDate, daysOfRow, cutoffOfRow, sharedCutoff } from "@/lib/next-delivery";
import { isOnVacation } from "@/lib/availability";

/**
 * @typedef {{ date: string, dayIndex: number } | null} NextDate
 * @typedef {{ kind: "pickup" | "delivery", key: string, place: string | null,
 *   placeKind: "point" | "zone" | "city" | null,
 *   next: NextDate, cutoff: { dayIndex: number, close: string } | null }} HandoverOption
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
    .filter((loc) => loc?.kind === "pickup")
    .map((loc) => {
      const cutoff = cutoffOfRow(loc);
      const days = (loc.pickup_days || []).filter(Boolean);
      return {
        kind: /** @type {const} */ ("pickup"),
        key: `pickup:${loc.id}`,
        place: pointName(loc),
        placeKind: /** @type {const} */ ("point"),
        cutoff,
        next: nextDeliveryDate({ days, orderWindow: producer?.order_window, cutoff, onVacation: ctx.onVacation, now: ctx.now }),
      };
    });
}

/**
 * @param {any} producer
 * @param {any[]} rows
 * @param {{ now: Date, onVacation: boolean }} ctx
 */
function nextForRows(producer, rows, ctx) {
  const days = [...new Set(rows.flatMap(daysOfRow))];
  const cutoff = sharedCutoff(rows);
  const next = nextDeliveryDate({ days, orderWindow: producer?.order_window, cutoff, onVacation: ctx.onVacation, now: ctx.now });
  return { next, cutoff };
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
  const mine = ctx.city ? loose.filter((a) => a.city === ctx.city) : [];
  if (mine.length > 0) {
    out.push({ kind: "delivery", key: `delivery:city:${ctx.city}`, place: ctx.city, placeKind: "city", ...nextForRows(producer, mine, ctx) });
  } else {
    out.push({ kind: "delivery", key: "delivery", place: null, placeKind: null, next: null, cutoff: null });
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
