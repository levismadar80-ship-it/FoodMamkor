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
import { localPhone } from "@/lib/product-orders";

/** @typedef {{ on: boolean, name: string, phone: string, message: string }} GiftForm */

export const NO_GIFT = /** @type {GiftForm} */ ({ on: false, name: "", phone: "", message: "" });

const MIN_LETTERS = 2;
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
  if ((gift.name.match(/[א-תa-zA-Z]/g) ?? []).length < MIN_LETTERS) return "name";
  return giftPhoneOk(gift.phone) ? null : "phone";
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
