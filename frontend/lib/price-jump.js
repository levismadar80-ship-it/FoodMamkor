// @ts-check
/**
 * Module:   price-jump
 * Purpose:  Which typed prices are so far from the one of today that a digit
 *           may be missing or added: 80 that became 8.
 * Does NOT: refuse a price, or ask (components/dashboard/PriceJumpAsk.jsx).
 * Related:  backend services/price_jump.py, the same question in an AI app's
 *           preview; the limit is the server's PRICE_JUMP_TIMES.
 * History:  MEH-4821 (creation, 01/01/2027)
 */
import { agorotToShekels } from "@/lib/money";
import SHARED from "@/lib/server-form-constants.json";

const JUMP = SHARED.price_jump_times;

/** @typedef {{ name?: string | null, before?: number | string | null, after?: number | string | null }} PriceChange in shekels */

/** @param {PriceChange} change */
function jumped({ before, after }) {
  const [was, is] = [Number(before ?? 0), Number(after ?? 0)];
  return was > 0 && is > 0 && Math.max(was, is) / Math.min(was, is) >= JUMP;
}

/** @param {PriceChange[]} changes */
export const priceJumps = (changes) => changes.filter(jumped);

/**
 * What a discount does to the price of one unit, or of each option when the
 * options have prices of their own. All in agorot.
 * @param {import("@/components/dashboard/DiscountLeft").Margin} margin @param {(regular: number) => number} after
 * @returns {PriceChange[]}
 */
export const discountChanges = (margin, after) =>
  (margin.sizes ?? [{ name: null, price: margin.regular }]).map(({ name, price }) => ({
    name, before: agorotToShekels(price), after: agorotToShekels(after(price)),
  }));
