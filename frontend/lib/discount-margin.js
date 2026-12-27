// @ts-check
/**
 * Module:   discount-margin
 * Purpose:  What is left for the business from one unit once a discount is
 *           given: the numbers behind the line under the owner's discount forms.
 * Does NOT: take off the site's commission or VAT, as «נשאר לכם» on an order
 *           doesn't either (backend services/product_order_margin.py), or
 *           decide whether a discount is allowed (the server does).
 * Related:  components/dashboard/DiscountLeft.jsx.
 */

/**
 * @param {number} regular the unit's price now, in agorot
 * @param {number | null} after the unit's price with the discount, in agorot
 * @param {number | null} cost what one unit costs the business, in agorot
 * @returns {{ left: number, before: number } | null} null when there is no
 *   lower price or no cost to count from
 */
export function leftAfterDiscount(regular, after, cost) {
  if (cost === null || after === null || !(after > 0 && after < regular)) return null;
  return { left: Math.round(after - cost), before: Math.round(regular - cost) };
}

/** The unit price after a percent off. @param {number} regular @param {number} percent */
export const afterPercent = (regular, percent) => (regular * (100 - percent)) / 100;
