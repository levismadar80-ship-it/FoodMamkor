// @ts-check
/**
 * Module:   order-delivery-days
 * Purpose:  MEH-4207: the delivery slots that reach the buyer's city. A city in
 *           a zone with hours of its own gets only those; any other city gets
 *           the shared delivery hours on the days its delivery area names (all
 *           of them when it names none, or when the city has no area).
 * Touches:  nothing: a pure function of the menu slots and the business's
 *           delivery_areas.
 * Related:  backend/app/services/order_delivery_days.py (the same rule; the
 *           server refuses an hour this would hide) · lib/handover-options.js
 *           (a looser city match).
 * History:  MEH-4207 (creation); Refs MEH-4467 (an hour whose city stopped
 *           taking orders for that day is not offered).
 */

import { CITY_ALIASES } from "@/data/cities";
import { DELIVERY_DAYS } from "./delivery-days";
import { cutoffMoment, cutoffOfRow, cutoffPassed } from "./next-delivery";
import { israelWeekday } from "./product-weekdays";

/** backend/app/data/cities.py city_key: geresh/gershayim, dashes and «קריית»
 *  evened out, spaces collapsed. @param {string | null | undefined} value */
function plainKey(value) {
  return (value || "")
    .replace(/׳/g, "'")
    .replace(/״/g, '"')
    .replace(/[-־–—]/g, " ")
    .replace(/(^|\s)(קרי)י(ת)(?=\s|$)/g, "$1$2$3") // drop the double yod: a regex, not copy (MEH-1687)
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

const ALIAS_BY_KEY = new Map(Object.entries(CITY_ALIASES).map(([alias, city]) => [plainKey(alias), city]));

/**
 * The form a city is compared in, the same as the server's (alias folded,
 * then city_key), so «קרית גת» finds a row saved as «קריית גת».
 * @param {string | null | undefined} value
 */
export function cityMatchKey(value) {
  const key = plainKey(value);
  const official = ALIAS_BY_KEY.get(key);
  return official ? plainKey(official) : key;
}

/**
 * The buyer's city as the delivery rules see it.
 * @param {any[] | null | undefined} areas  producer.delivery_areas
 * @param {string | null | undefined} city
 * @returns {{ zone: string | null, days: Set<number>, cutoff: { dayIndex: number, close: string } | null }}
 */
export function cityDays(areas, city) {
  const wanted = cityMatchKey(city);
  const row = wanted ? (areas || []).find((a) => a && cityMatchKey(a.city) === wanted) : null;
  if (!row) return { zone: null, days: new Set(), cutoff: null };
  const days = new Set((row.delivery_days || []).map((/** @type {string} */ d) => DELIVERY_DAYS.indexOf(d)).filter((/** @type {number} */ i) => i >= 0));
  return { zone: row.zone_name || null, days, cutoff: cutoffOfRow(row) };
}

/**
 * Whether the delivery hours depend on the city at all: some area is in a zone,
 * closes on its own hour, or is not served on every day on offer. When not,
 * the form need not ask the city first. MEH-4821: the page now names the days
 * of the shared hours for every city, so naming days is no difference by itself.
 * @param {any[] | null | undefined} areas
 * @param {{ start: string, fulfilment: string }[]} slots the times on offer
 */
export function deliveryVariesByCity(areas, slots) {
  const offered = new Set(slots.filter((s) => s.fulfilment === "delivery").map((s) => israelWeekday(s.start)));
  return (areas || []).some((a) => {
    if (!a) return false;
    const { zone, days, cutoff } = cityDays([a], a.city);
    return Boolean(zone || cutoff) || (days.size > 0 && [...offered].some((day) => !days.has(day)));
  });
}

/**
 * The slots a buyer in `city` may pick. Pickup slots pass untouched.
 * @template {{ start: string, fulfilment: string, zone_name?: string | null }} S
 * @param {S[]} slots
 * @param {any[] | null | undefined} areas
 * @param {string | null | undefined} city
 * @param {Date} [now]
 * @returns {S[]}
 */
export function deliverySlotsForCity(slots, areas, city, now = new Date()) {
  const { zone, days, cutoff } = cityDays(areas, city);
  const zonesWithHours = new Set(slots.filter((s) => s.fulfilment === "delivery" && s.zone_name).map((s) => s.zone_name));
  return slots.filter((s) => {
    if (s.fulfilment !== "delivery") return true;
    if (cutoffPassed(s.start, cutoff, now)) return false;
    if (s.zone_name) return s.zone_name === zone;
    if (zone && zonesWithHours.has(zone)) return false; // the zone's own hours win
    return days.size === 0 || days.has(israelWeekday(s.start));
  });
}

/**
 * When «מקבלים הזמנות עד» of the slot's own place closes it: the pickup
 * point's, or the delivery city's. Empty for a place that states none.
 * MEH-4467: the order-by line counted only the business's notice.
 * @param {{ start: string, fulfilment: string, location_id?: string | null } | undefined} slot
 * @param {{ locations?: any[] | null, delivery_areas?: any[] | null }} producer
 * @param {string | null | undefined} city
 * @param {boolean} [byOwner] an order the owner adds herself has no deadline
 * @returns {string[]}
 */
export function slotCutoffs(slot, producer, city, byOwner = false) {
  if (byOwner || !slot || slot.fulfilment === "shipping") return [];
  const cutoff = slot.fulfilment === "delivery"
    ? cityDays(producer.delivery_areas, city).cutoff
    : cutoffOfRow((producer.locations || []).find((l) => l && l.id === slot.location_id));
  const at = cutoffMoment(slot.start, cutoff);
  return at ? [at] : [];
}
