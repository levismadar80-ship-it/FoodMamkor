// @ts-check
/**
 * Module:   order-cart
 * Purpose:  What a buyer has picked on a business page before she sends an
 *           order request: the menu read, and the pure sums over her picks.
 * Touches:  GET /producers/{id}/order-menu (only for a business whose page
 *           payload says `takes_site_orders`).
 * Does NOT: send anything — the order sheet (stage 5c) owns the phone code
 *           and the POST. Nothing here is stored: a reload starts empty.
 * Related:  lib/use-order-cart.js (the React state over these helpers),
 *           backend/app/routers/product_order_offer.py::get_order_menu,
 *           backend/app/models/product_orders.py (the two caps, read from lib/server-constants.json)
 * History:  MEH-3216 stage 5b (creation); MEH-3617 (a pick is a product or
 *           one of its variants: the key is lib/product-variants.js::lineKey);
 *           MEH-3746 (the owner's preview reads her own menu); daily stock
 *           (27/11: `left` on each product and variant)
 */

import api from "@/lib/api";
import { GetOrderMenuProducersProducerIdOrderMenuGetResponse } from "@/lib/generated/api.zod";
import { mostLeft } from "@/lib/daily-stock";
import { splitKey, variantFor, variantsOf } from "@/lib/product-variants";
import { choiceValid, countsOf, groupsOf, optionsAgorot, pickedOptions } from "@/lib/dish-choice"; // MEH-4572
import { isWeighedUnit } from "@/lib/order-basics";

// The caps and the pure pick sums live in lib/order-cart-picks.js, which the
// header's cart link reads on every page without this file's menu schema.
// Re-exported so every business-page import keeps working.
export { MAX_QTY_PER_ITEM, MAX_LINES, setQty, pickedCount } from "@/lib/order-cart-picks";

/** @typedef {import("zod").infer<typeof GetOrderMenuProducersProducerIdOrderMenuGetResponse>} OrderMenu */
/** @typedef {OrderMenu["products"][number]} MenuProduct */
/** @typedef {Record<string, number>} Picks line key (product id, or product~variant) → quantity, only quantities ≥ 1 */

/**
 * The menu, or null when the business does not take orders after all (the
 * page payload can be a few minutes stale) or the read failed. A failed read
 * hides «הוספה»; it never breaks the page.
 * @param {string} producerId
 * @param {string} producerId
 * @param {() => void} [onFail] the read failed (not a 404, which means no orders)
 * @returns {Promise<OrderMenu | null>}
 */
export async function loadOrderMenu(producerId, onFail) {
  return readMenu(() => api.get(`/producers/${producerId}/order-menu`), onFail);
}

/**
 * MEH-3746: the owner's own menu as a buyer would get it, read with her token
 * even while ordering is off (the public menu 404s until it is on).
 * @param {() => void} [onFail] the read failed
 * @returns {Promise<OrderMenu | null>}
 */
export async function loadOwnerMenuPreview(onFail) {
  return readMenu(() => api.get("/producers/me/order-menu/preview"), onFail);
}

/**
 * Each caller passes its own `api.get` with the path written out, so the
 * route scanners (unwired-route-guard, check_api_contract) see both reads.
 * @param {() => Promise<{ data: unknown }>} read
 * @param {() => void} [onFail]
 * @returns {Promise<OrderMenu | null>}
 */
async function readMenu(read, onFail) {
  let response;
  try {
    response = await read();
  } catch (err) {
    if (/** @type {any} */ (err)?.response?.status !== 404) onFail?.();
    return null;
  }
  // Report an invalid response once. A callback failure is not a second
  // network error, and a stock calculation failure is not a missing menu.
  const parsed = GetOrderMenuProducersProducerIdOrderMenuGetResponse.safeParse(response?.data);
  if (parsed.success) return withDailyStock(parsed.data);
  onFail?.();
  return null;
}

/**
 * Daily stock: each product and variant carries `left`, the most a buyer can
 * pick on any offered day (null = no limit), for the stepper.
 * @param {OrderMenu} menu
 * @returns {OrderMenu}
 */
export function withDailyStock(menu) {
  return {
    ...menu,
    products: menu.products.map((p) => ({
      ...p,
      left: mostLeft(menu, p.id),
      variants: (p.variants ?? []).map((v) => ({ ...v, left: mostLeft(menu, p.id, v.id) })),
    })),
  };
}

/**
 * The sum the bar shows, in agorot. A price range counts at its HIGH end, the
 * same price the order route stores (services/product_order_create.py::order_lines:
 * the buyer is told the most she might pay), and a pick whose product left
 * the menu or sold out counts as nothing.
 * @param {Picks} picks
 * @param {MenuProduct[]} products
 */
export function pickedTotalAgorot(picks, products) {
  const byId = new Map(products.map((p) => [p.id, p]));
  let total = 0;
  for (const [key, qty] of Object.entries(picks)) {
    const line = pickedLine(byId, key);
    if (line) total += line.unitAgorot * qty;
  }
  return total - multiBuySavingAgorot(picks, products);
}

/**
 * What the quantity deals («3 ב-100», or a percent off from a quantity) take
 * off the picks. A product's lines count together; each full set saves
 * against the unit price, or the highest step reached takes its percent off
 * every unit, each at its own size's price; add-ons are paid per unit as before. The server's rule: services/product_multi_buy.py.
 * @param {Picks} picks
 * @param {MenuProduct[]} products
 */
export function multiBuySavingAgorot(picks, products) {
  const byId = new Map(products.map((p) => [p.id, p]));
  /** @type {Map<MenuProduct, { units: number, worth: number }>} */
  const picked = new Map();
  for (const [key, qty] of Object.entries(picks)) {
    const line = pickedLine(byId, key);
    if (!line) continue;
    const { units, worth } = picked.get(line.product) ?? { units: 0, worth: 0 };
    // The size's own price, before add-ons: the percent never comes off those.
    const base = line.variant ? line.variant.price_agorot : unitPriceAgorot(line.product);
    picked.set(line.product, { units: units + qty, worth: worth + qty * base });
  }
  let saving = 0;
  for (const [product, { units, worth }] of picked) saving += dealSavingAgorot(product, units, worth);
  return saving;
}

/**
 * What the product's quantity deal takes off `units` of it; 0 with no deal.
 * @param {MenuProduct} product @param {number} units
 * @param {number} worth those units at their own sizes' prices, before add-ons
 */
function dealSavingAgorot(product, units, worth) {
  const deal = product.multi_buy;
  if (deal) return Math.floor(units / deal.qty) * Math.max(0, deal.qty * unitPriceAgorot(product) - deal.price_agorot);
  return Math.floor((worth * reachedPercent(product, units)) / 100);
}

/**
 * The percent of the highest step `count` units reach, or 0.
 * @param {MenuProduct} product
 * @param {number} count
 */
export function reachedPercent(product, count) {
  const reached = (product.qty_discounts ?? []).filter((step) => count >= step.min_qty);
  return Math.max(0, ...reached.map((step) => step.percent));
}

/**
 * One unit as the order route prices it: the higher end of a range.
 * @param {MenuProduct} product
 */
export function unitPriceAgorot(product) {
  return Math.max(product.price_min_agorot, product.price_max_agorot);
}

/**
 * What one cart line is, or null when it can no longer be ordered: the
 * product left the menu or sold out, or the variant did (MEH-3617). A line
 * of a product with variants must name one. MEH-4572: a dish with add-on
 * groups needs a valid choice; `options` are its add-ons by name and count.
 * @param {Map<string, MenuProduct>} byId
 * @param {string} key
 * @returns {{ product: MenuProduct, variant: MenuProduct["variants"][number] | null, unitAgorot: number, options: { name: string, qty: number }[] } | null}
 */
export function pickedLine(byId, key) {
  const { productId, variantId, optionIds } = splitKey(key);
  const product = byId.get(productId);
  if (!product || !product.in_stock) return null;
  const base = baseLine(product, variantId);
  if (!base) return null;
  // MEH-4572: a dish with add-on groups is bought only with a valid choice
  // (its required groups filled); a choice that no longer fits today's menu
  // is dropped like a sold-out size. The server prices the add-ons again.
  const groups = groupsOf(product);
  if (groups.length === 0) return optionIds.length ? null : { ...base, options: [] };
  if (!choiceValid(groups, optionIds)) return null;
  const extra = optionsAgorot(groups, countsOf(optionIds), base.variant?.name ?? null);
  return { ...base, unitAgorot: base.unitAgorot + extra, options: pickedOptions(groups, optionIds) };
}

/**
 * The line before add-ons: the product, or the picked size.
 * @param {MenuProduct} product
 * @param {string | null} variantId
 */
function baseLine(product, variantId) {
  if (variantsOf(product).length === 0) {
    return variantId ? null : { product, variant: null, unitAgorot: unitPriceAgorot(product) };
  }
  // A bare key on a product that has variants is dropped: the row writes
  // `{product}~{variant}` even for a single one, so a bare key is a pick made
  // before the owner added variants, and keeping it would send a twin line.
  const variant = variantId ? variantFor(product, variantId) : null;
  if (!variant || !variant.in_stock) return null;
  return { product, variant, unitAgorot: variant.price_agorot };
}

/**
 * Picks that still match the menu: drops products or variants that left it
 * or sold out.
 * @param {Picks} picks
 * @param {MenuProduct[]} products
 * @returns {Picks}
 */
export function keepOrderable(picks, products) {
  const byId = new Map(products.map((p) => [p.id, p]));
  return Object.fromEntries(Object.entries(picks).filter(([key]) => pickedLine(byId, key)));
}

/**
 * The «בערך X ₪» a product row shows, or null when the row's price is exact.
 * With one variant it is that variant's price; with two or more each variant
 * shows its own price in the sheet, so the row shows none (MEH-3617).
 * @param {MenuProduct} product
 * @returns {number | null}
 */
export function rowEstimateAgorot(product) {
  const variants = variantsOf(product);
  if (variants.length > 1) return null;
  if (variants.length === 1) return variants[0].price_is_estimate ? variants[0].price_agorot : null;
  return product.price_is_estimate ? unitPriceAgorot(product) : null;
}

/**
 * Which message the row's estimate uses (MEH-3974): weighing for a product
 * sold by weight, «עד» for a price range on a unit product.
 * @param {MenuProduct} product
 */
export function rowEstimateKey(product) {
  return isWeighedUnit(product.price_unit) ? "producer.detail.order_cart.estimate" : "producer.detail.order_cart.estimate_range";
}

/**
 * Which kinds of estimate are said once under the products instead of on each
 * one: a kind that at least two of them share. The price in the row already
 * names the amount, so such a row needs no line of its own.
 * @param {Iterable<MenuProduct>} products
 * @returns {string[]} the kinds' `rowEstimateKey`s, in the order they appear
 */
export function sharedEstimateKeys(products) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const product of products) {
    if (rowEstimateAgorot(product) === null) continue;
    const key = rowEstimateKey(product);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].filter(([, count]) => count > 1).map(([key]) => key);
}
