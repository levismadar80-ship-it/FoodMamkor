// @ts-check
/**
 * Module:   order-gift
 * Purpose:  MEH-4876: an order sent as a gift, on the form: the blank fields,
 *           when it counts, what is missing, the request's `gift` part, and
 *           the recipient's number as people dial it (a landline too).
 * Does NOT: keep anything in storage: the fields are someone else's details.
 *           The server decides (backend schemas/product_order_gift.py).
 * Related:  components/public/OrderSheetGift.jsx, lib/order-sheet.js,
 *           components/dashboard/orders/GiftFacts.jsx
 * History:  MEH-4876 (creation)
 */

import { nationalFor } from "@/lib/phone";
import SHARED from "@/lib/server-constants.json";
import { localPhone } from "@/lib/product-orders";

/** @typedef {{ on: boolean, name: string, phone: string, message: string }} GiftForm */
/** `details`: flat, floor, entry code; part of whose place it is. @typedef {{ city: string, address: string, details: string }} Place */

export const NO_GIFT = /** @type {GiftForm} */ ({ on: false, name: "", phone: "", message: "" });

const LANDLINE_DIGITS = 8;
const MOBILE_DIGITS = 9;

/** Whether the number can be dialled in this market: a mobile or a landline. @param {string} phone */
export function giftPhoneOk(phone) {
  const national = nationalFor(phone, "any") ?? "";
  // A mobile with a digit missing is as long as a landline; no landline area starts with 5.
  if (national.length === LANDLINE_DIGITS) return !national.startsWith("5");
  return national.length === MOBILE_DIGITS;
}

/** The first field the server would refuse, or null. @param {GiftForm} gift @returns {"name" | "phone" | null} */
export function giftProblem(gift) {
  if ((gift.name.match(/[א-תa-zA-Z]/g) ?? []).length < SHARED.order_name_min_letters) return "name";
  return giftPhoneOk(gift.phone) ? null : "phone";
}

/** Whether a gift can't be sent yet; `say` gets a key under `error.api`. @param {GiftForm | null} gift @param {(key: string) => void} say */
export function giftRefused(gift, say) {
  const field = gift && giftProblem(gift);
  if (field) say(`order_gift_${field}`);
  return Boolean(field);
}

/** The gift that is sent: none on a pickup, or on an order the owner adds. @param {GiftForm} gift @param {{ away: boolean, manual: boolean }} order */
export function sentGift(gift, { away, manual }) {
  return away && !manual && gift.on ? gift : null;
}

/** What the browser may fill in: her own place, never a recipient's. @param {GiftForm | null} gift */
export function placeAutoComplete(gift) {
  return gift ? { city: "off", address: "off" } : { city: "address-level2", address: "street-address" };
}

/** The way a gift she cancelled to change opens on: one that delivers. @template {string} T @param {T[]} ways @param {{ manual: boolean, asGift: boolean }} order */
export function giftOpeningWay(ways, { manual, asGift }) {
  return asGift && !manual ? ways.find((way) => way !== "pickup") : undefined;
}

/** @param {Place} form @returns {Place} */
const ownPlaceOf = ({ city, address, details }) => ({ city, address, details });

/**
 * The form opened as a gift on `way`, or as it was when there is none. A draft
 * kept from before, which was not a gift, does not stand in for it: its place is
 * hers, set aside until she clears the box.
 * @template {{ gift: GiftForm, city: string, address: string, details: string, ownPlace: Place | null }} F
 * @template W
 * @param {F} form @param {W | undefined} way
 */
export function openAsGift(form, way) {
  if (!way) return form;
  const fresh = form.gift.on ? {} : { city: "", address: "", details: "", gift: { ...NO_GIFT, on: true }, ownPlace: ownPlaceOf(form) };
  return { ...form, ...fresh, fulfilment: way };
}

/**
 * What changes when she ticks or clears the box, or types in its fields: her
 * own place is set aside on ticking and comes back on clearing. Her entry code
 * must never go out with the recipient's address.
 * @param {{ gift: GiftForm, city: string, address: string, details: string, ownPlace: Place | null }} form
 * @param {GiftForm} next @param {string | null} homeCity the city she saved, for a form with nothing set aside
 */
export function switchGift(form, next, homeCity) {
  if (next.on === form.gift.on) return { gift: next };
  if (next.on) return { gift: next, slot: "", city: "", address: "", details: "", ownPlace: ownPlaceOf(form) };
  return { gift: next, slot: "", ...(form.ownPlace ?? { city: homeCity ?? "", address: "", details: "" }), ownPlace: null };
}

/** The request's part. @param {GiftForm | null | undefined} gift */
export function giftBody(gift) {
  if (!gift?.on) return {};
  const message = gift.message.trim();
  return { gift: { recipient_name: gift.name.trim(), recipient_phone: gift.phone.trim(), ...(message ? { message } : {}) } };
}

/** «050-123-4567», «04-812-3456». @param {string} digits */
export function giftPhoneText(digits) {
  const national = nationalFor(digits, "any");
  if (national?.length !== LANDLINE_DIGITS) return localPhone(digits);
  return `0${national[0]}-${national.slice(1, 4)}-${national.slice(4)}`;
}
