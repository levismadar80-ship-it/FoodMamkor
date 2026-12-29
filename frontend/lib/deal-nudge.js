// @ts-check
/**
 * Module:   deal-nudge
 * Purpose:  How many units are missing for a product's quantity discount, once
 *           the cart is at least half way there: «עוד 2 יחידות ותקבלו 10% הנחה
 *           על כולן». Further away it would only push, so nothing is said.
 * Does NOT: count the saving (lib/order-cart.js::multiBuySavingAgorot), or
 *           know about a sale (the menu leaves the discounts out while one runs).
 * Related:  components/public/OrderSheetLines.jsx (where it is shown).
 */

/**
 * @param {{ multi_buy?: { qty: number, price_agorot: number } | null, qty_discounts?: { min_qty: number, percent: number }[] | null }} product
 * @param {number} units how many of it are picked, over all its options
 * @param {number | null} room how many more can be added; null = no limit
 * @returns {{ missing: number, set?: { qty: number, price_agorot: number }, percent?: number } | null}
 */
export function dealNudge(product, units, room) {
  const set = product.multi_buy;
  // Each full set is behind her; the units over it count toward the next one.
  const have = set ? units % set.qty : units;
  const next = set ? null : (product.qty_discounts ?? []).find((step) => step.min_qty > units);
  const target = set?.qty ?? next?.min_qty;
  if (!target || !have || have * 2 < target) return null;
  const missing = target - have;
  if (room !== null && room < missing) return null;
  return set ? { missing, set } : { missing, percent: next?.percent };
}
