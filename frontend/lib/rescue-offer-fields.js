// @ts-check
/**
 * Module:   rescue-offer-fields
 * Purpose:  What «לפרסם סלים» holds, as the fields of an offer. The POST and
 *           the live preview both read it, so they cannot differ.
 * Does NOT: send anything, or say what is wrong with the form.
 * Related:  components/dashboard/RescueTab.jsx (publish) ·
 *           components/dashboard/RescueBagPreview.jsx
 * History:  MEH-4821 (taken out of RescueTab.publish)
 */
import { israelWallClockToIso } from "@/lib/dates";
import { agorotFromInput } from "@/lib/product-orders";

const MINUTE_MS = 60_000;

/** «בערך מה יש בסל», as the list it is kept as. @param {string} text */
export const splitItems = (text) => text.split(",").map((s) => s.trim()).filter(Boolean);

/**
 * @param {import("@/components/dashboard/RescuePublishForm").PublishForm} form
 * @param {string} date YYYY-MM-DD in Israel (MEH-3702: the day and the hours are on the Israel clock, not the device's)
 * @param {boolean} isItem one product, not a bag
 * @returns {{ date: string, qty_total: number, price_agorot: number | null, pickup_start: string | null, pickup_end: string | null, cancel_until: string | null, value_min_agorot?: number }}
 *   `price_agorot`: null or NaN when no price can be read. An emptied field is not a free bag: only a typed 0 is.
 */
export function offerFields(form, date, isItem) {
  const iso = (/** @type {string} */ hhmm) => israelWallClockToIso(`${date}T${hhmm}`);
  const start = iso(form.from);
  const price = agorotFromInput(form.price);
  const worth = agorotFromInput(form.worth) || 0; // empty or unreadable: no worth is claimed
  return {
    date, // Israel calendar day, not UTC (MEH-2678)
    qty_total: Number(form.qty_total),
    price_agorot: price,
    pickup_start: start,
    pickup_end: iso(form.to),
    // MEH-2722: the business picks how long before pickup free cancellation
    // ends (Sapir 6/11); half an hour is the default and the old fixed value.
    cancel_until: start && new Date(Date.parse(start) - Number(form.cancelMin) * MINUTE_MS).toISOString(),
    // Buyers see a worth only above the price (worthAgorot), so one at or
    // below it is not sent at all.
    ...(!isItem && price !== null && worth > price ? { value_min_agorot: worth } : {}),
  };
}
