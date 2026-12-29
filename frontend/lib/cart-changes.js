// @ts-check
/**
 * Module:   cart-changes
 * Purpose:  MEH-4467 — whose price moved at the business since she last
 *           touched her saved cart. Until now such a line took its new price
 *           with nothing said.
 * Touches:  nothing. Pure: lib/order-cart-saved.js keeps the snapshot, and
 *           lib/use-order-cart.js shows the toast.
 * Does NOT: say what can no longer be ordered (order-cart-saved.js
 *           noteUnavailable), or guard a price that moves while the order form
 *           is open: the server refuses that one (`expected_total_agorot`).
 * Related:  lib/order-cart.js
 * History:  MEH-4467 (creation, 27/12/2026)
 */

import { pickedLine } from "@/lib/order-cart";
import { orderLineName } from "@/lib/product-variants";

/** @typedef {import("@/lib/order-cart").MenuProduct} MenuProduct */

/**
 * One unit's price of each pick as the menu shows it now, in agorot. A pick
 * that cannot be ordered now keeps the price she last saw.
 * @param {Record<string, number>} picks
 * @param {MenuProduct[]} products
 * @param {Record<string, number>} before
 * @returns {Record<string, number>}
 */
export function seenNow(picks, products, before) {
  const byId = new Map(products.map((p) => [p.id, p]));
  /** @type {Record<string, number>} */
  const seen = {};
  for (const key of Object.keys(picks)) {
    const price = pickedLine(byId, key)?.unitAgorot ?? before[key];
    if (price !== undefined) seen[key] = price;
  }
  return seen;
}

/**
 * The lines of a cart just read back whose price is not the one she saw.
 * A cart saved before this file kept no prices, so nothing is said of it.
 * @param {Record<string, number>} picks
 * @param {MenuProduct[]} products
 * @param {Record<string, number>} before
 * @returns {{ name: string, price: number }[]}
 */
export function repricedLines(picks, products, before) {
  const byId = new Map(products.map((p) => [p.id, p]));
  return Object.keys(picks).flatMap((key) => {
    const line = pickedLine(byId, key);
    if (!line || !(before[key] > 0) || before[key] === line.unitAgorot) return [];
    return [{ name: orderLineName({ name: line.product.name, variant_name: line.variant?.name ?? null }), price: line.unitAgorot }];
  });
}
