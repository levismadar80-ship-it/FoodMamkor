// @ts-check
/**
 * Module:   product-preview
 * Purpose:  The product a customer would get if the owner saved now: what the
 *           form would send, laid over what is stored, with the discount that
 *           runs or the one being typed.
 * Does NOT: draw it (components/dashboard/ProductPreview.jsx) or decide what a
 *           discount allows; the server does (services/product_sale.py,
 *           product_multi_buy.py), and the same rules here only say when there
 *           is nothing to show yet.
 * Related:  lib/discount-margin.js (the rounding), components/ProductPrice.jsx
 * History:  MEH-4821 (creation)
 */
import { salePriceAfter } from "@/lib/discount-margin";
import { shekelsToAgorot } from "@/lib/money";

/** An empty field is null, never Number("") === 0 (MEH-2924). */
export const numberOrNull = (/** @type {unknown} */ v) => (v === null || v === undefined || v === "" ? null : Number(v));

/** One exact price in agorot, or null for a range or no price. @param {any} p */
function exactAgorot(p) {
  const min = numberOrNull(p.price_min);
  const max = numberOrNull(p.price_max);
  return min === null || (max !== null && max !== min) ? null : shekelsToAgorot(min);
}

const pricedBySize = (/** @type {any} */ p) => (p.variants ?? []).some((/** @type {any} */ v) => typeof v.price_agorot === "number");

/** The stored discount beside a price that was changed in the form: it stays
 * only while it is still lower than the new price, as the server counts it.
 * @param {any} saved @param {any} body */
function discountsAfter(saved, body) {
  const samePrice = numberOrNull(body.price_min) === numberOrNull(saved.price_min) && numberOrNull(body.price_max) === numberOrNull(saved.price_max);
  if (samePrice || pricedBySize(saved)) return {};
  const regular = exactAgorot(body);
  const { sale, multi_buy: deal, qty_discounts: steps } = saved;
  return {
    sale: sale && regular !== null && sale.price_agorot < regular ? { ...sale, regular_agorot: regular } : null,
    multi_buy: deal && regular !== null && deal.price_agorot < deal.qty * regular ? deal : null,
    qty_discounts: regular === null ? null : steps,
  };
}

/**
 * @param {any} body what the form would send
 * @param {any} [saved] the stored product, in an edit
 * @returns {any} null while it has no name
 */
export function previewProduct(body, saved) {
  if (!body.name) return null;
  const product = { ...saved, ...body, id: saved?.id ?? "preview", ...(saved && discountsAfter(saved, body)) };
  // The old free-text price shows only while there is no number.
  if (numberOrNull(body.price_min) !== null) delete product.price_range;
  return product;
}

/** A sale at one price. @param {any} product @param {number | null} price agorot @param {string} endsAt */
export function withSale(product, price, endsAt) {
  const regular = exactAgorot(product);
  if (price === null || regular === null || !(price >= 1 && price < regular)) return null;
  return { ...product, sale: { price_agorot: price, regular_agorot: regular, ends_at: endsAt } };
}

/** A percent off every size; the page shows the cheapest one in stock. @param {any} product @param {number | null} percent @param {string} endsAt */
export function withSizesSale(product, percent, endsAt) {
  if (percent === null) return null;
  const own = exactAgorot(product);
  const sizes = product.variants.map((/** @type {any} */ v) => {
    const regular = v.price_agorot ?? own;
    return { id: v.id, in_stock: v.in_stock !== false, price_agorot: salePriceAfter(regular, percent), regular_agorot: regular };
  });
  const stocked = sizes.filter((/** @type {any} */ s) => s.in_stock);
  const shown = (stocked.length ? stocked : sizes).reduce((/** @type {any} */ a, /** @type {any} */ b) => (b.price_agorot < a.price_agorot ? b : a));
  return { ...product, sale: { price_agorot: shown.price_agorot, regular_agorot: shown.regular_agorot, ends_at: endsAt, percent, sizes } };
}

/** «3 ב-100». @param {any} product @param {number | null} qty @param {number | null} price agorot for the set */
export function withDeal(product, qty, price) {
  const regular = exactAgorot(product);
  if (qty === null || price === null || regular === null || !(price >= 1 && price < qty * regular)) return null;
  return { ...product, multi_buy: { qty, price_agorot: price } };
}

/** Percent off by quantity. @param {any} product @param {{ min_qty: number, percent: number }[] | null} steps */
export const withSteps = (product, steps) => (steps?.length ? { ...product, qty_discounts: steps } : null);
