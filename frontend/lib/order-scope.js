// @ts-check
/**
 * Module:   order-scope
 * Purpose:  Which of a business's orders one helper gets, as one value for a
 *           select: every order, one pickup point's, or deliveries only. Used
 *           for order staff and for the extra WhatsApp / email addresses.
 * Does NOT: decide who sees what. The server does, on every read and every
 *           message (backend/app/services/order_scope.py).
 * Related:  components/dashboard/orders/OrderScopeSelect.jsx, lib/staff.js,
 *           lib/order-destinations.js
 * History:  MEH-4467 (creation, 26/12/2026)
 */

/** Her pickup point was deleted: she gets nothing until the owner chooses again. */
export const LOST_POINT = "lost";

/**
 * @typedef {{ orders_scope?: string | null, pickup_location_id?: string | null }} ScopedRow
 * @typedef {{ points: any[], delivers: boolean, split: boolean }} OrderGroups
 */

/** A saved row → the select's value. @param {ScopedRow} row */
export function scopeValue(row) {
  if (row.pickup_location_id) return row.pickup_location_id;
  if (row.orders_scope === "point") return LOST_POINT;
  return row.orders_scope === "deliveries" ? "deliveries" : "all";
}

/** The select's value → the fields the server takes. @param {string} value */
export function scopeBody(value) {
  if (value === "all" || value === "deliveries") return { orders_scope: value };
  return { orders_scope: "point", pickup_location_id: value };
}

/**
 * How this business's orders split: its pickup points and deliveries, or its
 * own address and deliveries. With points, a pickup window that names none is
 * the points' shared week (backend order_places.expand_to_points), so no order
 * is at her own address. `split`: two groups or more, so there is something to
 * choose.
 * @param {{ windows?: any[] | null, points?: any[] | null, ships?: boolean }} business
 * @returns {OrderGroups}
 */
export function orderGroups({ windows, points, ships = false }) {
  const rows = windows ?? [];
  const delivers = ships || rows.some((w) => w.fulfilment === "delivery");
  const list = points ?? [];
  const ownAddress = list.length === 0 && rows.some((w) => w.fulfilment === "pickup");
  return { points: list, delivers, split: list.length + Number(delivers) + Number(ownAddress) >= 2 };
}
