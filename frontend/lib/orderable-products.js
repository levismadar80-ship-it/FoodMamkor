// @ts-check
/**
 * Module:   orderable-products
 * Purpose:  The business's own products as the «הזמנות» tab switches them
 *           (open for ordering on the site, sold out, daily stock). The prep
 *           list moved to the server (lib/daily-stock-owner.js, 27/11).
 * Touches:  GET /producers/me/products/ordering ·
 *           PUT /producers/me/products/{id}/ordering ·
 *           PATCH /producers/me/products/ordering (many at once, MEH-4344)
 * Does NOT: change a product's price, name or unit — the product routes in
 *           producer_me.py own those. The PUT takes the whole row, so
 *           contains_alcohol is sent back unchanged; price_unit is left out
 *           (omitted = kept, MEH-2936).
 * Related:  lib/product-orders.js (the orders, the list groups),
 *           backend/app/routers/product_order_offer.py
 * History:  MEH-3216 gaps (creation; split from product-orders.js, which is
 *           at its size limit) · MEH-4344 (saveProductsOrderingBulk)
 */

import api from "@/lib/api";
import {
  GetMyProductsOrderingProducersMeProductsOrderingGetResponse,
  PatchProductsOrderingProducersMeProductsOrderingPatchResponse,
  PutProductOrderingProducersMeProductsProductIdOrderingPutResponse,
} from "@/lib/generated/api.zod";

/** @returns {Promise<any[]>} */
export async function loadProductsOrdering() {
  const { data } = await api.get("/producers/me/products/ordering");
  return GetMyProductsOrderingProducersMeProductsOrderingGetResponse.parse(data).products;
}

/**
 * Save one product with one field changed; the rest of the row goes back
 * as it was read.
 * @param {any} product
 * @param {{ is_orderable?: boolean, in_stock?: boolean, daily_limit?: number | null, lead_days?: number | null, min_order_qty?: number | null, order_qty_step?: number | null, pairs_with?: string[], variant_limits?: { id: string, daily_limit: number | null }[] }} change
 */
export async function saveProductOrdering(product, change) {
  const body = {
    is_orderable: product.is_orderable,
    in_stock: product.in_stock,
    // MEH-2936: no price_unit — the product form owns it, and a row read
    // before an edit there would send the old unit back over it.
    contains_alcohol: product.contains_alcohol,
    ...change,
  };
  const { data } = await api.put(`/producers/me/products/${product.id}/ordering`, body);
  return { ...product, ...PutProductOrderingProducersMeProductsProductIdOrderingPutResponse.parse(data) };
}


/**
 * MEH-4344: one change for many products at once («בחירת כמה»). The server
 * answers with the whole list again, and the ids of products it did not open
 * because they have no price.
 * @param {string[]} ids
 * @param {{ is_orderable?: boolean, in_stock?: boolean, lead_days?: number }} change
 * @returns {Promise<{ products: any[], needsPrice: string[] }>}
 */
export async function saveProductsOrderingBulk(ids, change) {
  const { data } = await api.patch("/producers/me/products/ordering", { product_ids: ids, ...change });
  const parsed = PatchProductsOrderingProducersMeProductsOrderingPatchResponse.parse(data);
  return { products: parsed.products, needsPrice: (parsed.needs_price ?? []).map(String) };
}
