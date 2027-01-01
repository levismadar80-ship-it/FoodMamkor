// @ts-check
/**
 * Module:   product-price
 * Purpose:  What a product's price is per (MEH-2936): «80₪ לבקבוק»,
 *           «35–60 ₪ לק״ג», and for `unit` just the price, so a product that
 *           never chose a unit reads exactly as before. Rendered by
 *           components/ProductPrice.jsx on every product surface.
 * Does NOT: format shekels — that is lib/utils.js:formatPriceRange (MEH-1140).
 * Related:  backend/app/models/product_orders.py:PRODUCT_PRICE_UNITS (the
 *           same list; tests/test_meh2936_product_unit.py compares them).
 * History:  MEH-2936 (creation).
 */
import { formatAgorot } from "@/lib/money";
import { runningSale, saleFrom, variantPrice } from "@/lib/product-variants";
import { formatPriceRange } from "@/lib/utils";

/** The order is the order the owner sees them in the form. */
export const PRICE_UNITS = [
  "unit", "kg", "100g", "bottle", "box", "pack",
  // MEH-4423: what eggs, honey, cooked food, oil, bread and catering are sold by.
  "jar", "liter", "tray", "pan", "loaf", "person",
];

/** Units that print nothing next to the price. */
const SILENT_UNITS = new Set(["unit"]);

/**
 * @param {string | null | undefined} unit
 * @returns {boolean} true when a label goes next to the price
 */
function showsUnit(unit) {
  return typeof unit === "string" && PRICE_UNITS.includes(unit) && !SILENT_UNITS.has(unit);
}

/**
 * The label that follows the price («לבקבוק»), or null for `unit` and for an
 * unknown value. Kept apart from the price because the price renders inside a
 * dir="ltr" span (MEH-1140) and a Hebrew label inside it would be reordered.
 * @param {{ price_unit?: string | null }} product
 * @param {(key: string) => string} tUnit — the `price_unit` namespace
 * @returns {string | null}
 */
export function productUnitLabel(product, tUnit) {
  return showsUnit(product.price_unit) ? tUnit(String(product.price_unit)) : null;
}

/**
 * Whether the product has a price to show as a number: its own, or that of a
 * size. A product priced only per size is not «מחיר בפנייה» (MEH-4467).
 * @param {any} product
 * @returns {boolean}
 */
export function hasNumericPrice(product) {
  return productNumericPrice(product) !== null || variantPrice(product) !== null;
}

/**
 * The price a product is sold at right now, the one answer for every place
 * that states it: the running sale, else its sizes', else its own. A place
 * that read price_min itself kept the regular price during a sale (MEH-4821).
 * Null when there is no number («מחיר בפנייה», or a free-text price_range).
 * @param {any} product @param {Date} now
 * @returns {{ text: string, from: boolean, sale: import("@/lib/product-variants").Sale | null } | null}
 */
export function priceNow(product, now) {
  const sale = runningSale(product, now);
  // The sale carries the price to show: of the cheapest size when it is a
  // percent off sizes with prices of their own.
  const variant = sale ? null : variantPrice(product);
  const own = variant ? formatPriceRange(variant.shekels, variant.shekels) : productNumericPrice(product);
  const text = sale ? formatAgorot(sale.price_agorot) : own;
  return text ? { text, from: sale ? saleFrom(product, sale) : Boolean(variant?.from), sale } : null;
}

/**
 * The numeric price, or null when the product has none (free-text
 * `price_range` products keep their own rendering).
 * @param {{ price_min?: number | string | null, price_max?: number | string | null }} product
 * @returns {string | null}
 */
export function productNumericPrice(product) {
  return product.price_min !== null && product.price_min !== undefined ? formatPriceRange(product.price_min, product.price_max) || null : null;
}
