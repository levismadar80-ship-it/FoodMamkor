// @ts-check
/**
 * Module:   order-day
 * Purpose:  The owner's day sheet, as data: which days have accepted orders,
 *           the orders of one day, and how they split into pickup places and
 *           delivery zones, the deliveries in driving order (city, then street).
 * Touches:  nothing — pure functions over the orders the page already read
 *           (lib/product-orders.js loadAcceptedOrders).
 * Does NOT: count what to pack for the full day (the server's prep list
 *           does, lib/daily-stock-owner.js) or build a navigation link
 *           (lib/nav-links.js deliveryNavLinks).
 * Related:  components/dashboard/orders/OrderDaySheet.jsx,
 *           app/[locale]/producer/dashboard/orders/day/page.js
 * History:  MEH-4201 (creation; delivery days stage 3b)
 */

import { handoverOf, israelDay } from "@/lib/product-orders";
import { collator } from "@/lib/intl-cache";

/**
 * The Israel days that have an accepted order, from `today` on, soonest first.
 * @param {any[]} orders
 * @param {string} today "YYYY-MM-DD" on the Israel clock
 * @returns {string[]}
 */
export function orderDays(orders, today) {
  const days = new Set();
  for (const order of orders) {
    const day = israelDay(order.slot_start);
    if (day && day >= today) days.add(day);
  }
  return [...days].sort();
}

// One collator for every comparison of a sort (MEH-4167).
const BY_TEXT = collator("he", { numeric: true });

/**
 * @param {string | null | undefined} a
 * @param {string | null | undefined} b
 */
function byText(a, b) {
  return BY_TEXT.compare(a ?? "", b ?? "");
}

/** Soonest slot first (a day order: its agreed hour, MEH-4012), then by name,
 * so the list reads like the day goes. */
function bySlot(a, b) {
  const at = (/** @type {any} */ order) => Date.parse(handoverOf(order).start);
  return at(a) - at(b) || byText(a.customer_name, b.customer_name);
}

/** The order a driver goes in: city, then street, then the slot. */
function byRoute(a, b) {
  return byText(a.delivery_city, b.delivery_city) || byText(a.delivery_address, b.delivery_address) || bySlot(a, b);
}

/**
 * Orders under one heading each. A key of "" is the orders with no named
 * place (a business with one place, or an order from before places existed);
 * that group comes first and carries no heading of its own.
 * @param {any[]} orders
 * @param {(order: any) => string} keyOf
 * @param {(a: any, b: any) => number} sort
 * @returns {{ label: string, orders: any[] }[]}
 */
function groupBy(orders, keyOf, sort) {
  /** @type {Map<string, any[]>} */
  const groups = new Map();
  for (const order of orders) {
    const key = keyOf(order);
    groups.set(key, [...(groups.get(key) ?? []), order]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === "" ? -1 : b === "" ? 1 : byText(a, b)))
    .map(([label, list]) => ({ label, orders: [...list].sort(sort) }));
}

/**
 * One day's accepted orders, split for the sheet: pickups by place, then
 * deliveries by zone. Both group by the order's place_label.
 * @param {any[]} orders every accepted order
 * @param {string} day "YYYY-MM-DD" on the Israel clock
 * @returns {{ count: number, pickups: { label: string, orders: any[] }[], deliveries: { label: string, orders: any[] }[] }}
 */
export function groupDay(orders, day) {
  const mine = orders.filter((order) => israelDay(order.slot_start) === day);
  // MEH-4293: a parcel goes with the deliveries (an address, sorted by city).
  const pickups = mine.filter((order) => order.fulfilment === "pickup" || !order.fulfilment);
  const deliveries = mine.filter((order) => order.fulfilment === "delivery" || order.fulfilment === "shipping");
  return {
    count: mine.length,
    pickups: groupBy(pickups, (order) => (order.place_label ?? "").trim(), bySlot),
    deliveries: groupBy(deliveries, (order) => (order.place_label ?? "").trim(), byRoute),
  };
}

/** @typedef {"pickup-unlabelled" | "delivery-unlabelled"} UnlabelledDayScope */
/** @typedef {{kind: "all"} | {kind: "invalid"} | {kind: "point" | "zone", label: string} | {kind: "scope", key: UnlabelledDayScope}} DayPlace */

/** Parse one explicit named scope. An empty, repeated or mixed selector is
 * not an unfiltered request and must not display the full day's orders.
 * @param {Pick<URLSearchParams, "getAll">} search
 * @returns {DayPlace}
 */
export function dayPlace(search) {
  const points = search.getAll("point");
  const zones = search.getAll("zone");
  const scopes = search.getAll("scope");
  const count = points.length + zones.length + scopes.length;
  if (count === 0) return { kind: "all" };
  if (count !== 1) return { kind: "invalid" };
  if (scopes.length) {
    const key = scopes[0];
    return key === "pickup-unlabelled" || key === "delivery-unlabelled"
      ? { kind: "scope", key }
      : { kind: "invalid" };
  }
  const label = (points[0] ?? zones[0] ?? "").trim();
  if (!label) return { kind: "invalid" };
  return { kind: points.length === 1 ? "point" : "zone", label };
}

/** @param {DayPlace} scope */
export function dayPlaceQuery(scope) {
  if (scope.kind === "scope") return `&scope=${scope.key}`;
  if (scope.kind === "point" || scope.kind === "zone") return `&${scope.kind}=${encodeURIComponent(scope.label)}`;
  return "";
}

/** The business DTO omits the sole point/zone's label; scope only that unnamed bucket.
 * @param {"point" | "zone"} kind
 * @param {string} label
 * @returns {DayPlace}
 */
export function dayGroupScope(kind, label) {
  if (label) return { kind, label };
  return { kind: "scope", key: kind === "point" ? "pickup-unlabelled" : "delivery-unlabelled" };
}

/** Keep one group in its own pickup/delivery namespace, or no rows.
 * @param {ReturnType<typeof groupDay>} day
 * @param {DayPlace} scope
 * @returns {ReturnType<typeof groupDay>}
 */
export function filterToGroup(day, scope) {
  if (scope.kind === "all") return day;
  const pickupLabel = scope.kind === "point" ? scope.label : scope.kind === "scope" && scope.key === "pickup-unlabelled" ? "" : null;
  const deliveryLabel = scope.kind === "zone" ? scope.label : scope.kind === "scope" && scope.key === "delivery-unlabelled" ? "" : null;
  const pickups = pickupLabel === null ? [] : day.pickups.filter((place) => place.label === pickupLabel);
  const deliveries = deliveryLabel === null ? [] : day.deliveries.filter((place) => place.label === deliveryLabel);
  const count = [...pickups, ...deliveries].reduce((sum, place) => sum + place.orders.length, 0);
  return { count, pickups, deliveries };
}

/** How many separately printable groups the day splits into. */
export function placeCount(/** @type {ReturnType<typeof groupDay>} */ day) {
  return day.pickups.length + day.deliveries.length;
}

/** MEH-4467: the one place of a day that has only one, as a named scope, so
 * its list can be handed over without first splitting a day that has nothing
 * to split; null when the day has none or several.
 * @param {ReturnType<typeof groupDay>} day
 * @returns {DayPlace | null}
 */
export function onlyPlace(day) {
  if (placeCount(day) !== 1) return null;
  const [pickup] = day.pickups;
  return pickup ? dayGroupScope("point", pickup.label) : dayGroupScope("zone", day.deliveries[0].label);
}

/**
 * «What to pack» for a filtered view, from the shown orders' own lines (the
 * server's prep list counts the whole day, so it would leak the other places).
 * @param {ReturnType<typeof groupDay>} day
 * @returns {any[]} lines shaped as the prep list's: name, variant_name, options, price_unit, confirmed
 */
export function packLinesOf(day) {
  /** @type {Map<string, any>} */
  const lines = new Map();
  for (const group of [...day.pickups, ...day.deliveries]) {
    for (const order of group.orders) {
      for (const item of order.items ?? []) {
        // Keep distinct catalog products/variants separate even when their
        // labels match; old lines without ids still group by their snapshot.
        const productId = item.product_id ?? null;
        const variantId = item.variant_id ?? null;
        const key = JSON.stringify([productId, variantId, item.name, item.variant_name ?? "", item.options ?? [], item.price_unit ?? ""]);
        const line = lines.get(key) ?? {
          packKey: key, product_id: productId, variant_id: variantId, name: item.name, variant_name: item.variant_name,
          options: item.options, price_unit: item.price_unit, confirmed: 0,
        };
        line.confirmed += Number(item.qty) || 0;
        lines.set(key, line);
      }
    }
  }
  return [...lines.values()];
}
