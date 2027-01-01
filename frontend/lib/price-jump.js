// @ts-check
/**
 * Module:   price-jump
 * Purpose:  Which typed prices are so far from the one of today that a digit
 *           may be missing or added: 80 that became 8.
 * Does NOT: refuse a price, or ask (components/dashboard/PriceJumpAsk.jsx).
 * History:  MEH-4821 (creation, 01/01/2027)
 */

// A missing or an added last digit moves a price about ten times. Three times
// also catches most other slips, and a usual price rise stays well under it.
export const JUMP = 3;

/** @typedef {{ name?: string | null, before?: number | string | null, after?: number | string | null }} PriceChange in shekels */

/** @param {PriceChange} change */
function jumped({ before, after }) {
  const [was, is] = [Number(before ?? 0), Number(after ?? 0)];
  return was > 0 && is > 0 && Math.max(was, is) / Math.min(was, is) >= JUMP;
}

/** @param {PriceChange[]} changes */
export const priceJumps = (changes) => changes.filter(jumped);
