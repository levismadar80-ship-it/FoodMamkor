// @ts-check
/**
 * Module:   product-pairs
 * Purpose:  «מתאים גם» in the order sheet: which of the products the business
 *           named beside those in the cart can join this order as it stands.
 * Does NOT: guess. A business that named none gets none. Does NOT offer what
 *           one tap cannot add (a product with sizes or add-ons), alcohol, or
 *           a product that would leave the order without its time.
 * Related:  components/public/OrderPairs.jsx (draws them),
 *           components/dashboard/orders/ProductPairsField.jsx (the owner's pick)
 * History:  27/12/2026 (creation; a gap against Shopify, Sapir 26/12)
 */

import { stockSlots } from "@/lib/daily-stock";
import { addedInSheet } from "@/lib/dish-choice";
import { MAX_LINES } from "@/lib/order-cart-picks";
import { quantityRule } from "@/lib/order-quantity";
import { lineKey, splitKey, variantsOf } from "@/lib/product-variants";
import { cartSlots } from "@/lib/product-weekdays";

/** How many the owner may name, and how many the sheet offers at once. */
export const PAIRS_MAX = 3;

/** One tap adds it: its key and the least one order takes. @param {any} product */
export function pairLine(product) {
  const only = variantsOf(product)[0];
  return { key: lineKey(product.id, only?.id), qty: quantityRule(product).least };
}

/** @param {any} product */
function oneTap(product) {
  const only = variantsOf(product)[0];
  return !addedInSheet(product) && product.in_stock && (only ? only.in_stock : true) && !product.contains_alcohol;
}

/**
 * The times an order can still take when the sheet asks for its city or its
 * pickup point first and she has not said: any of them, not none.
 * @template {{ location_id?: string | null }} S
 * @param {{ cityFirst: boolean, place: string, open: S[], reach: S[] }} order
 * @returns {S[]}
 */
export function timesLeft({ cityFirst, place, open, reach }) {
  if (cityFirst) return open;
  return place ? reach.filter((s) => s.location_id === place) : reach;
}

/**
 * @param {Record<string, number>} picks
 * @param {Map<string, any>} byId the menu's products
 * @param {{ menu: any, slots: { start: string }[], slot: string, shipping?: boolean, manual?: boolean, now: Date }} order
 *   slots: the times this order can still take (its way, city and pickup
 *   point); slot: the one she picked, "" before that; shipping: a parcel,
 *   which takes only products that are sent
 * @returns {any[]}
 */
export function pairsFor(picks, byId, { menu, slots, slot, shipping = false, manual = false, now }) {
  // The business writes its own order with no offers beside it. A full cart
  // refuses one more line, so there is nothing to tap.
  if (manual || Object.keys(picks).length >= MAX_LINES) return [];
  const inCart = new Set(Object.keys(picks).map((key) => splitKey(key).productId));
  const named = [...inCart].flatMap((id) => byId.get(id)?.pairs_with ?? []).map(String);
  const fits = (/** @type {any} */ product) => {
    if (shipping && !product.ships) return false;
    const { key, qty } = pairLine(product);
    const next = { ...picks, [key]: qty };
    const open = stockSlots(cartSlots(slots, next, byId, now).slots, menu, next).slots;
    return slot ? open.some((s) => s.start === slot) : open.length > 0;
  };
  return [...new Set(named)]
    .filter((id) => !inCart.has(id))
    .map((id) => byId.get(id))
    .filter((product) => product && oneTap(product) && fits(product))
    .slice(0, PAIRS_MAX);
}
