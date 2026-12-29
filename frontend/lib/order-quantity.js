// @ts-check
/**
 * Module:   order-quantity
 * Purpose:  How many units of a product one order may take on the buyer's
 *           side: its minimum («לפחות 12») and its step («בכפולות של 6»), the
 *           next amount up and down, and the first product in a cart whose
 *           amount cannot be sent.
 * Does NOT: refuse an order — the server does, by the same count over all of
 *           the product's lines (backend/app/services/product_daily_stock.py
 *           refuse_wrong_quantity). Does NOT touch a saved cart: an amount
 *           below the rule stays, and its line says what is missing.
 * Related:  components/public/OrderStepper.jsx (the jumps), components/public/
 *           OrderSheetLines.jsx (the line), lib/daily-stock.js (what is left)
 * History:  27/12/2026 (creation; a gap against Shopify, Sapir 26/12)
 */

import { splitKey } from "@/lib/product-variants";
import { addedInSheet } from "@/lib/dish-choice";

/** @typedef {{ least: number, step: number }} QuantityRule */

/** @type {QuantityRule} */
export const ANY_QUANTITY = Object.freeze({ least: 1, step: 1 });

/**
 * The rule of a product: a step alone is also the least one order may take.
 * @param {any} product @returns {QuantityRule}
 */
export function quantityRule(product) {
  const step = product?.order_qty_step ?? 1;
  return { least: product?.min_order_qty ?? step, step };
}

/**
 * The rule its − n + moves by. A product bought by size, flavour or add-on is
 * counted over several lines, so each line moves by one and the cart says
 * what is missing.
 * @param {any} product @returns {QuantityRule}
 */
export function stepperRule(product) {
  return addedInSheet(product) ? ANY_QUANTITY : quantityRule(product);
}

/**
 * Fewer left on every offered day than one order may take: sold out for her.
 * @param {any} product @param {QuantityRule} rule
 */
export function tooFewLeft(product, { least }) {
  return typeof product?.left === "number" && product.left < least;
}

/** The next amount up that fits the rule. @param {number} qty @param {QuantityRule} rule */
export function nextUp(qty, { least, step }) {
  return qty < least ? least : (Math.floor(qty / step) + 1) * step;
}

/** The next amount down, 0 once it would fall under the least. @param {number} qty @param {QuantityRule} rule */
export function nextDown(qty, { least, step }) {
  const next = (Math.ceil(qty / step) - 1) * step;
  return next < least ? 0 : next;
}

/** @param {number} qty @param {QuantityRule} rule */
const fits = (qty, { least, step }) => qty >= least && qty % step === 0;

/**
 * The first product of the cart whose amount, over all its lines, is under
 * its least or off its step; null when the cart can be sent.
 * @param {Record<string, number>} picks
 * @param {Map<string, any>} byId the menu's products
 * @param {boolean} [manual] the business writes the order itself: any amount goes
 * @returns {{ productId: string, lastKey: string, product: any, qty: number, rule: QuantityRule } | null}
 */
export function quantityMiss(picks, byId, manual = false) {
  if (manual) return null;
  /** @type {Map<string, { qty: number, lastKey: string }>} */
  const sums = new Map();
  for (const [key, qty] of Object.entries(picks)) {
    const { productId } = splitKey(key);
    sums.set(productId, { qty: (sums.get(productId)?.qty ?? 0) + qty, lastKey: key });
  }
  for (const [productId, { qty, lastKey }] of sums) {
    const product = byId.get(productId);
    const rule = quantityRule(product);
    if (product && !fits(qty, rule)) return { productId, lastKey, product, qty, rule };
  }
  return null;
}
