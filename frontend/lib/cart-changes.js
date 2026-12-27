// @ts-check
/**
 * Module:   cart-changes
 * Purpose:  MEH-4467 — what changed at the business since she last touched
 *           her saved cart: a product that can no longer be ordered, or one
 *           whose price moved. Until now the first left the cart and the
 *           second took its new price with nothing said.
 * Touches:  nothing. Pure: lib/order-cart-saved.js keeps the snapshot, and
 *           lib/use-order-cart.js shows the toast.
 * Does NOT: decide what is orderable (lib/order-cart.js pickedLine does).
 * Related:  lib/order-cart.js
 * History:  MEH-4467 (creation, 27/12/2026)
 */

import { pickedLine } from "@/lib/order-cart";
import { orderLineName, splitKey } from "@/lib/product-variants";

/**
 * What she saw of one line: its name, one unit's price in agorot, and `gone`
 * once she was told that it cannot be ordered now.
 * @typedef {{ name: string, price: number, gone?: boolean }} SeenLine
 */

/** @param {import("@/lib/order-cart").MenuProduct[]} products */
const mapOf = (products) => new Map(products.map((p) => [p.id, p]));

/**
 * The picks as the menu shows them now. A pick that cannot be ordered keeps
 * what was known of it, marked as told.
 * @param {Record<string, number>} picks
 * @param {import("@/lib/order-cart").MenuProduct[]} products
 * @param {Record<string, SeenLine>} [before]
 * @returns {Record<string, SeenLine>}
 */
export function seenNow(picks, products, before = {}) {
  const byId = mapOf(products);
  /** @type {Record<string, SeenLine>} */
  const seen = {};
  for (const key of Object.keys(picks)) {
    const line = pickedLine(byId, key);
    if (line) seen[key] = { name: orderLineName({ name: line.product.name, variant_name: line.variant?.name ?? null }), price: line.unitAgorot };
    else if (before[key]) seen[key] = { ...before[key], gone: true };
    else seen[key] = { name: byId.get(splitKey(key).productId)?.name ?? "", price: 0, gone: true };
  }
  return seen;
}

/**
 * What to tell her about a cart that was just read back. A cart saved before
 * this file kept no snapshot: a product still on the menu is named from it,
 * and one that left the menu has no name to show.
 * @param {Record<string, number>} picks the saved picks, before any is dropped
 * @param {import("@/lib/order-cart").MenuProduct[]} products
 * @param {Record<string, SeenLine>} before
 * @returns {{ gone: string[], repriced: { name: string, price: number }[] }}
 */
export function cartChanges(picks, products, before) {
  const now = seenNow(picks, products, before);
  /** @type {string[]} */
  const gone = [];
  /** @type {{ name: string, price: number }[]} */
  const repriced = [];
  for (const [key, line] of Object.entries(now)) {
    const was = before[key];
    if (line.gone) {
      if (!was?.gone && line.name && !gone.includes(line.name)) gone.push(line.name);
    } else if (was && was.price > 0 && was.price !== line.price) {
      repriced.push({ name: line.name, price: line.price });
    }
  }
  return { gone, repriced };
}
