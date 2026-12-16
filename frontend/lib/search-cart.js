// @ts-check
/**
 * Module:   search-cart
 * Purpose:  «הוספה לסל» from a product card on the search results page: one
 *           more of this product in the cart its business keeps on this
 *           browser, the same cart the business page restores.
 * Touches:  browser localStorage, through lib/order-cart-saved.js only.
 * Does NOT: decide whether the product may be added (the server's `can_add`,
 *           backend/app/services/product_search.py::can_add_as_is) or check it
 *           against today's menu (the business page does, on restore, with
 *           lib/order-cart.js keepOrderable).
 * Related:  components/SearchProductRow.jsx (the caller),
 *           lib/use-order-cart.js (reads the saved cart on the business page)
 * History:  14/12/2026 (creation: product results in search)
 */

import { readSavedCart, saveCart } from "@/lib/order-cart-saved";
import { setQty } from "@/lib/order-cart";

/**
 * Add one of `productId` to the saved cart of `producerId`.
 * @param {string} producerId
 * @param {string} productId
 * @returns {boolean} false when the cart is full (MAX_LINES, MAX_QTY_PER_ITEM)
 */
export function addOneToSavedCart(producerId, productId) {
  const picks = readSavedCart(producerId) ?? {};
  const next = setQty(picks, { id: productId, qty: (picks[productId] ?? 0) + 1 });
  if (next === picks) return false;
  saveCart(producerId, next);
  return true;
}
