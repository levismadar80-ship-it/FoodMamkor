// @ts-check
/**
 * Module:   order-cart-picks
 * Purpose:  The pure part of a buyer's picks: the two caps, changing one
 *           line's quantity, and counting what is picked.
 * Touches:  lib/server-constants.json only.
 * Does NOT: read a menu or hold the order-menu schema (lib/order-cart.js does,
 *           and that schema is large). The header's cart link and the saved
 *           carts import this file, so every page's first load stays free of
 *           it (spec 60, first-load JS budget).
 * Related:  lib/order-cart.js (re-exports these), lib/order-cart-saved.js,
 *           lib/use-saved-carts.js
 * History:  MEH-4069 (split out of order-cart.js when the header got its cart
 *           link, first-load JS on /he/map went 447 → 448.8 KB)
 */

import SHARED from "@/lib/server-constants.json";

// PRODUCT_ORDER_MAX_QTY_PER_ITEM / PRODUCT_ORDER_MAX_LINES, generated copy
// (backend/app/models/product_orders.py). The server refuses past them; the
// page stops the «+» there so the buyer never builds an order it would refuse.
export const MAX_QTY_PER_ITEM = SHARED.order_max_qty_per_item;
export const MAX_LINES = SHARED.order_max_lines;

/** @typedef {Record<string, number>} Picks line key (product id, or product~variant) → quantity, only quantities ≥ 1 */

/**
 * The picks with one product's quantity changed. Zero removes the line; a new
 * line past MAX_LINES and a quantity past MAX_QTY_PER_ITEM are refused (the
 * picks come back unchanged).
 * @param {Picks} picks
 * @param {{ id: string, qty: number }} change
 * @returns {Picks}
 */
export function setQty(picks, { id, qty }) {
  const next = { ...picks };
  if (qty <= 0) {
    delete next[id];
    return next;
  }
  if (qty > MAX_QTY_PER_ITEM) return picks;
  if (!(id in picks) && Object.keys(picks).length >= MAX_LINES) return picks;
  next[id] = qty;
  return next;
}

/** @param {Picks} picks */
export function pickedCount(picks) {
  return Object.values(picks).reduce((sum, qty) => sum + qty, 0);
}

