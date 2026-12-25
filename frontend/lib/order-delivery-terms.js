// @ts-check
/**
 * Module:   order-delivery-terms
 * Purpose:  What the business page already says about delivery, read next to
 *           the order settings that say it a second time: the nationwide price
 *           («משלוחים לכל הארץ») beside the parcel's, and the delivery minimum
 *           beside the order minimum. Two prices or two minimums that nobody
 *           compares is how a customer sees one sum on the page and pays another.
 * Touches:  nothing: pure functions of GET /producers/me and the form.
 * Does NOT: change a saved value. It fills an empty form and names a gap.
 * Related:  components/dashboard/orders/ShippingSettings.jsx,
 *           OrderSettingsAdvanced.jsx; the page's own fields are edited in
 *           producer/dashboard/edit/cards/DeliveryCard.jsx.
 * History:  Refs MEH-4467 (creation).
 */
import { agorotFromInput } from "./product-orders";

/** @param {any} value @returns {number | null} */
const amount = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/**
 * The page's delivery terms the order settings compare with (shekels).
 * @param {any} me  GET /producers/me, or null when the read failed
 */
export function pageDelivery(me) {
  if (!me) return null;
  const areas = (me.delivery_areas || []).map((/** @type {any} */ a) => amount(a?.min_order));
  const minimums = me.offers_delivery ? [amount(me.delivery_min_order), ...areas].filter((m) => m !== null && m > 0) : [];
  return {
    nationwide: Boolean(me.offers_delivery && me.delivery_nationwide),
    fee: amount(me.delivery_fee),
    freeAbove: amount(me.free_delivery_above),
    daysMax: amount(me.delivery_days_max),
    minimums: [...new Set(minimums)],
  };
}

/**
 * The parcel fields to fill when she turns shipping on, from the page's
 * nationwide terms. Only when no fee was ever written here.
 * @param {any} form @param {ReturnType<typeof pageDelivery>} page @param {number[]} transitChoices
 * @returns {Record<string, any>}
 */
export function shippingFromPage(form, page, transitChoices) {
  if (!page?.nationwide || page.fee === null || form.shippingFee !== "") return {};
  const days = page.daysMax;
  return {
    shippingFee: String(page.fee),
    ...(page.freeAbove && form.shippingFreeAbove === "" ? { shippingFreeAbove: String(page.freeAbove) } : {}),
    ...(days !== null && transitChoices.includes(days) && form.shipping_transit_days === null ? { shipping_transit_days: days } : {}),
  };
}

/**
 * How the parcel's terms differ from the page's, or null when they agree.
 * @param {any} form @param {ReturnType<typeof pageDelivery>} page
 * @returns {{ key: "not_on_page" } | { key: "fee_differs", page: number, here: number } | { key: "free_differs" } | null}
 */
export function shippingGap(form, page) {
  if (!page || !form.shipping_enabled) return null;
  if (!page.nationwide) return { key: "not_on_page" };
  const fee = agorotFromInput(form.shippingFee);
  if (page.fee === null || fee === null || Number.isNaN(fee)) return null;
  if (fee !== page.fee * 100) return { key: "fee_differs", page: page.fee, here: fee / 100 };
  const freeAbove = agorotFromInput(form.shippingFreeAbove);
  // A free parcel has no «free above» to compare.
  if (fee === 0 || Number.isNaN(freeAbove)) return null;
  return (freeAbove ?? 0) === (page.freeAbove ?? 0) * 100 ? null : { key: "free_differs" };
}
