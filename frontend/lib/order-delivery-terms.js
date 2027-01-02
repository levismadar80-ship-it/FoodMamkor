// @ts-check
/**
 * Module:   order-delivery-terms
 * Purpose:  One place for delivery: the parcel a business sends by post or
 *           courier (order settings) is edited beside its own nationwide
 *           delivery (business page), and costs the same unless she once wrote
 *           two different prices. Pure rules: when the two share one price,
 *           what to save, which delivery days have no order hours, and which
 *           days a city or a zone can pick once there are such hours.
 * Touches:  nothing: pure functions of the two records and the form.
 * Does NOT: change a saved price on its own. Two different prices stay, and
 *           are named, until she picks one.
 * Related:  components/dashboard/orders/ShippingSettings.jsx (the fields),
 *           components/dashboard/edit/cards/use-order-side.js (loads and saves);
 *           backend/app/services/product_order_shipping.py price_follows_page
 *           (the same «one price» when the page is saved from elsewhere).
 * History:  Refs MEH-4467 (creation; then one place instead of a comparison).
 */
import { DELIVERY_DAYS } from "./delivery-days";
import { agorotToShekels, shekelsToAgorot } from "./money";
import { agorotFromInput, shekelsPlain } from "./product-orders";
import SHARED from "@/lib/server-constants.json";

// The server's 1..14 (SHIPPING_TRANSIT_DAYS_MAX).
const TRANSIT_MAX = SHARED.shipping_transit_days_max;

/** @param {any} value @returns {number | null} */
const amount = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** What the page states beside the order settings: its delivery minimums
 * (shekels) and the days ahead it asks for.
 * @param {any} me  GET /producers/me, or null when the read failed */
export function pageDelivery(me) {
  if (!me) return null;
  const areas = (me.delivery_areas || []).map((/** @type {any} */ a) => amount(a?.min_order));
  const minimums = me.offers_delivery ? [amount(me.delivery_min_order), ...areas].filter((m) => m !== null && m > 0) : [];
  return { minimums: [...new Set(minimums)], leadDays: amount(me.order_lead_days) };
}

/** What the page states after the order settings were saved. A changed notice
 * changes the page's days too (page_days_after on the server), so the number read
 * when the screen opened no longer names a choice (MEH-4467).
 * @param {any} page @param {any} before @param {any} after  the settings */
export const afterNotice = (page, before, after) =>
  page && before.lead_time_hours !== after.lead_time_hours ? { ...page, leadDays: null } : page;

/**
 * The page's nationwide terms, out of DeliveryCard's form or its last saved copy.
 * @typedef {{ nationwide: boolean, fee: number | null, freeAbove: number | null, daysMax: number | null }} PageTerms
 * @param {any} form @returns {PageTerms}
 */
export function pageTerms(form) {
  const number = (/** @type {any} */ v) => (v === "" || v === null || v === undefined ? null : Number(v));
  return {
    nationwide: Boolean(form.offersDelivery && form.nationwide),
    fee: number(form.fee),
    freeAbove: number(form.freeAbove),
    daysMax: number(form.dmax),
  };
}

/** Settings → the form's shipping fields (shekel strings, as the minimum).
 * @param {any} settings */
export function shippingForm(settings) {
  const shekels = (/** @type {number | null | undefined} */ agorot) => ((agorot ?? null) === null ? "" : shekelsPlain(agorot));
  return {
    shipping_enabled: Boolean(settings.shipping_enabled),
    shippingFee: shekels(settings.shipping_fee_agorot),
    shippingFreeAbove: shekels(settings.shipping_free_above_agorot),
    shipping_transit_days: settings.shipping_transit_days ?? null,
    onePrice: false,
  };
}

/** How a parcel's price differs from the page's, or null when they agree.
 * @param {any} parcel @param {PageTerms} page
 * @returns {{ key: "fee_differs", page: number, here: number } | { key: "free_differs" } | null} */
export function shippingGap(parcel, page) {
  const fee = agorotFromInput(parcel.shippingFee);
  if (!page.nationwide || page.fee === null || fee === null || Number.isNaN(fee)) return null;
  if (fee !== shekelsToAgorot(page.fee)) return { key: "fee_differs", page: page.fee, here: agorotToShekels(fee) };
  const freeAbove = agorotFromInput(parcel.shippingFreeAbove);
  // A free parcel has no «free above» to compare.
  if (fee === 0 || Number.isNaN(freeAbove)) return null;
  return (freeAbove ?? 0) === shekelsToAgorot(page.freeAbove ?? 0) ? null : { key: "free_differs" };
}

/**
 * Whether the parcel takes the page's nationwide price: always for a parcel
 * switched on now, and for a saved one that cost the same or whose owner asked
 * for one price. A saved parcel with another price keeps it. Judged on what
 * is stored, not on what is being typed, so a field never vanishes mid-word.
 * @param {any} parcel @param {any} saved the parcel as stored
 * @param {PageTerms} page @param {PageTerms} savedPage
 */
export function onePrice(parcel, saved, page, savedPage) {
  if (!page.nationwide || page.fee === null) return false;
  if (parcel.onePrice || !saved.shipping_enabled) return true;
  return savedPage.nationwide && savedPage.fee !== null && !shippingGap(saved, savedPage);
}

/** The page's delivery time as the parcel's days on the way, when it is one.
 * @param {PageTerms} page */
export const pageTransit = (page) =>
  page.daysMax !== null && page.daysMax >= 1 && page.daysMax <= TRANSIT_MAX ? page.daysMax : null;

/**
 * The page's terms as this parcel reads them: days on the way that were saved
 * different from the page's stay the parcel's own, as a price does.
 * @param {any} parcel @param {any} saved @param {PageTerms} page @param {PageTerms} savedPage
 * @returns {PageTerms}
 */
export function parcelPage(parcel, saved, page, savedPage) {
  const days = saved.shipping_enabled && !parcel.onePrice ? saved.shipping_transit_days : null;
  return days !== null && days !== pageTransit(savedPage) ? { ...page, daysMax: null } : page;
}

/**
 * The shipping part of the PUT body, or a message key.
 * @param {any} parcel @param {PageTerms | null} shared the page's terms, when one price holds
 * @returns {{ body?: Record<string, unknown>, problem?: string }}
 */
export function shippingBody(parcel, shared) {
  // Off: its other fields are not on screen, so they are neither judged nor sent.
  if (!parcel.shipping_enabled) return { body: { shipping_enabled: false } };
  if (shared) {
    return {
      body: {
        shipping_enabled: true,
        shipping_fee_agorot: shekelsToAgorot(Number(shared.fee)),
        shipping_free_above_agorot: shared.freeAbove ? shekelsToAgorot(shared.freeAbove) : null,
        shipping_transit_days: pageTransit(shared) ?? parcel.shipping_transit_days ?? null,
      },
    };
  }
  const fee = agorotFromInput(parcel.shippingFee);
  const freeAbove = agorotFromInput(parcel.shippingFreeAbove);
  if (Number.isNaN(fee) || Number.isNaN(freeAbove) || freeAbove === 0) return { problem: "bad_amount" };
  if (fee === null) return { problem: "shipping_fee_required" };
  return {
    body: {
      shipping_enabled: true,
      shipping_fee_agorot: fee,
      shipping_free_above_agorot: freeAbove,
      shipping_transit_days: parcel.shipping_transit_days ?? null,
    },
  };
}

/**
 * The delivery days of each zone that has order hours of its own (the server
 * writes them on the page: delivery_zones.py), and the days of the shared hours.
 * @param {any[] | null | undefined} windows
 * @returns {{ byZone: Record<string, string[]>, shared: string[] }}
 */
export function deliveryHourDays(windows) {
  const rows = (windows || []).filter((row) => row.fulfilment === "delivery");
  const days = (/** @type {any[]} */ some) => DELIVERY_DAYS.filter((_, i) => some.some((row) => row.weekday === i));
  const zones = [...new Set(rows.map((row) => row.zone_name).filter(Boolean))];
  return {
    byZone: Object.fromEntries(zones.map((zone) => [zone, days(rows.filter((row) => row.zone_name === zone))])),
    shared: days(rows.filter((row) => !row.zone_name)),
  };
}

/**
 * The days a city or a zone can pick: those of the shared delivery hours, plus
 * one already stored, so a saved day never vanishes. No hours: every day.
 * @param {string[]} hourDays @param {string[]} stored
 */
export const dayChoices = (hourDays, stored) =>
  hourDays.length === 0 ? DELIVERY_DAYS : DELIVERY_DAYS.filter((day) => hourDays.includes(day) || stored.includes(day));

/**
 * MEH-3484: a city's stored days survive a save that left its select on the
 * first of them; picking another day (or none) replaces the list.
 * @param {string[] | null | undefined} stored @param {string | null | undefined} day
 * @returns {string[]}
 */
export function keepDays(stored, day) {
  const days = stored || [];
  if (days.length > 1 && (day || "") === days[0]) return days;
  return day ? [day] : [];
}

/** The business's one delivery day, when nothing else is stored: nothing to pick.
 * @param {string[]} hourDays @param {string[]} stored @returns {string | null} */
export const onlyDeliveryDay = (hourDays, stored) =>
  hourDays.length === 1 && stored.every((day) => day === hourDays[0]) ? hourDays[0] : null;

/**
 * Days chosen on the page that no order hour covers, so nobody can order for
 * them on the site. Nothing to say when there are no shared delivery hours.
 * @param {{ cities: string[], days: Record<string, string>, storedDays: Record<string, string[]>, zones: any[] }} form
 * @param {ReturnType<typeof deliveryHourDays>} hours
 */
export function daysWithNoHours(form, hours) {
  if (hours.shared.length === 0) return [];
  const zoned = new Set(form.zones.flatMap((zone) => zone.cities));
  const chosen = new Set([
    ...form.zones.filter((zone) => !hours.byZone[zone.savedName || zone.name]).flatMap((zone) => zone.days),
    ...form.cities.filter((city) => !zoned.has(city)).flatMap((city) => keepDays(form.storedDays[city], form.days[city])),
  ]);
  return DELIVERY_DAYS.filter((day) => chosen.has(day) && !hours.shared.includes(day));
}
