// @ts-check
/**
 * Module:   featured-products-ssr
 * Purpose:  Reads the home «היכרות» business's products on the server, so the
 *           page knows before it is painted whether the band has a products row.
 * Touches:  GET /producers/{id} through lib/server-first-json.js (one attempt,
 *           2.5 s, kept as long as the page: HOME_CACHE, MEH-4825).
 * Does NOT: choose the products (lib/featured-products.js does, for both sides).
 * History:  MEH-3080 follow-up, 23/12/2026 (creation). The row used to be read
 *           in the browser only. Its reserved place closed when the business
 *           had no product with a photo, and everything below the band moved up
 *           207px on a phone.
 */
import { FeaturedBusinessSchema } from "@/lib/api-responses-business";
import { pickFeaturedProducts } from "@/lib/featured-products";
import { HOME_CACHE } from "@/lib/producer-cache";
import { serverFirstJson } from "@/lib/server-first-json";

/** What a tile reads (ProductPrice and the variants' price included). */
const TILE_FIELDS = ["id", "name", "image_url", "price_min", "price_max", "price_unit", "price_range", "variants", "sale", "multi_buy", "qty_discounts"];

/** @param {unknown} json */
const isBusiness = (json) => FeaturedBusinessSchema.safeParse(json).success;

/** @param {any} product */
const tileOf = (product) => Object.fromEntries(TILE_FIELDS.map((field) => [field, product[field]]));

/**
 * The band's business with its products, for the first HTML. An empty list,
 * or none at all when the read failed, means no row.
 * @template {{ id?: string } | null} F
 * @param {F} featured
 * @returns {Promise<F>}
 */
export async function withFeaturedProducts(featured) {
  if (!featured?.id) return featured;
  const business = await serverFirstJson(`/producers/${featured.id}`, isBusiness, HOME_CACHE);
  if (!business) return featured;
  return { ...featured, products: pickFeaturedProducts(business).map(tileOf) };
}
