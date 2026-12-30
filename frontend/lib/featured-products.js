// @ts-check
/**
 * Module:   featured-products
 * Purpose:  Which products the home «היכרות» band shows: up to three, each
 *           with a photo.
 * Does NOT: pick the business (lib/featured-producer.js), read it (the page
 *           does on the server, lib/featured-products-ssr.js; the browser for a
 *           business near the visitor, home/HomeFeaturedForPlace.jsx), or draw the row
 *           (app/[locale]/home/HomeFeaturedProducts.jsx).
 * History:  MEH-3080 follow-up, 23/12/2026 (moved out of HomeFeaturedProducts,
 *           a client file the server page cannot call).
 */
import { FeaturedBusinessSchema } from "@/lib/api-responses-business";
import { orderProducts } from "@/lib/product-display-order";

const FEATURED_PRODUCTS_MAX = 3;

/**
 * The first products that have a photo, in the order the business page
 * shows them (groups first, lib/product-display-order.js).
 * @param {unknown} data a GET /producers/{id} answer
 * @returns {Array<any>}
 */
export function pickFeaturedProducts(data) {
  const parsed = FeaturedBusinessSchema.safeParse(data);
  if (!parsed.success) return [];
  const products = orderProducts(
    /** @type {Array<any>} */ (parsed.data.products ?? []),
    /** @type {Array<any>} */ (parsed.data.product_groups ?? []),
  );
  return products.filter((p) => p.image_url).slice(0, FEATURED_PRODUCTS_MAX);
}
