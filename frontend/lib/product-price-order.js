// @ts-check
/**
 * Module:   product-price-order
 * Purpose:  Sorting and filtering a shop's products by price: the one price a
 *           product is compared by, the order, and which «עד N ₪» choices a
 *           shop has a use for.
 * Does NOT: draw anything (components/public/ProductPriceFilter.jsx), or sort
 *           the search results: the server does, over every match
 *           (backend services/product_search.py). Both read
 *           tests/fixtures/product_compare_price_cases.json.
 * Related:  lib/product-display-order.js (the shop's own order, the default)
 * History:  MEH-4467 (creation, Sapir 30/12/2026)
 */
import { agorotToShekels, shekelsToAgorot } from "@/lib/money";
import { SEARCH_FROM } from "@/lib/product-menu-filter";
import { runningSale, variantPrice } from "@/lib/product-variants";

/** @typedef {"default" | "price_asc" | "price_desc"} ProductSort */

/** The orders by price; the words are in messages «product_price_filter». */
export const PRICE_SORTS = /** @type {const} */ (["price_asc", "price_desc"]);

const CEILINGS = [30, 50, 100, 200];
const HUNDRED_GRAMS_IN_KILO = 10;

/**
 * The lowest price the page shows for the product, in agorot; a price for 100
 * grams counts for the kilo. Null = no price.
 * @param {any} product @param {Date} now
 * @returns {number | null}
 */
export function comparePrice(product, now) {
  const sale = runningSale(product, now);
  const shekels = sale ? agorotToShekels(sale.price_agorot) : variantPrice(product)?.shekels ?? Number(product.price_min ?? 0);
  if (!(Number(shekels) > 0)) return null;
  const agorot = Number(shekelsToAgorot(Number(shekels)));
  return product.price_unit === "100g" ? agorot * HUNDRED_GRAMS_IN_KILO : agorot;
}

/**
 * The products up to the ceiling, in the order asked. No price: last in both
 * directions, and never under a ceiling. Equal prices keep the order they had.
 * @template P
 * @param {P[]} products
 * @param {{ sort: ProductSort, upTo: number | null }} choice @param {Date} now
 * @returns {P[]}
 */
export function arrangeByPrice(products, { sort, upTo }, now) {
  const rows = products.map((product) => ({ product, price: comparePrice(product, now) }));
  const max = upTo === null ? null : Number(shekelsToAgorot(upTo));
  const kept = max === null ? rows : rows.filter(({ price }) => price !== null && price <= max);
  if (sort !== "default") {
    const way = sort === "price_asc" ? 1 : -1;
    kept.sort((a, b) => (a.price === null || b.price === null
      ? Number(a.price === null) - Number(b.price === null)
      : way * (a.price - b.price)));
  }
  return kept.map(({ product }) => product);
}

/**
 * The ceilings that leave some priced products and drop others, each a
 * different number of them.
 * @param {any[]} products @param {Date} now
 */
export function priceCeilings(products, now) {
  const prices = products.map((p) => comparePrice(p, now)).filter((p) => p !== null);
  let before = 0;
  return CEILINGS.filter((ceiling) => {
    const under = prices.filter((p) => p <= Number(shekelsToAgorot(ceiling))).length;
    if (under === before || under === prices.length) return false;
    before = under;
    return true;
  });
}

/** A long enough list, with prices that differ. @param {any[]} products @param {Date} now */
export function offersPriceFilter(products, now) {
  if (products.length < SEARCH_FROM) return false;
  return new Set(products.map((p) => comparePrice(p, now)).filter((p) => p !== null)).size > 1;
}
