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
  // Down, so a loss of part of an agora is never shown as breaking even.
  return { left: Math.floor(after - cost), before: regular - cost };
}

/** An option's price in a percent sale, down to 10 agorot, as the server counts it (services/product_sale.py after_percent). @param {number} regular @param {number} percent */
export const salePriceAfter = (regular, percent) => Math.floor((regular * (100 - percent)) / 1000) * 10;

/** The unit price after a percent off, the saving rounded down as the server does. @param {number} regular @param {number} percent */
export const afterPercent = (regular, percent) => regular - Math.floor((regular * percent) / 100);

/** The whole number typed, when it is in the range. @param {string} text @param {{ min: number, max: number }} range @returns {number | null} */
export function wholeIn(text, range) {
  const value = Number(text.trim());
  return text.trim() && Number.isInteger(value) && value >= range.min && value <= range.max ? value : null;
}
