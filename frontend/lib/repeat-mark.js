// @ts-check
/**
 * Module:   repeat-mark
 * Purpose:  Remembers that the next order at one business replaces a weekly
 *           repeat the buyer just stopped, so its order sheet opens with
 *           «להזמין את זה שוב כל שבוע» ticked (MEH-4467).
 *           The same for a gift (MEH-4876): a changed gift order opens as a gift.
 * Does NOT: store anything. In memory until the page is reloaded, as
 *           lib/chosen-way.js, so /privacy's list of what the browser keeps
 *           stays true. Not part of lib/order-repeat.js: the homepage loads
 *           lib/order-again.js, and must not carry the API schemas with it.
 * Related:  lib/order-again.js (sets it), components/public/OrderSheet.jsx
 */

import { onSignOut } from "@/lib/sign-out-cleanup";

/** @type {string | null} */
let repeatAt = null;

/** @param {string} producerId */
export function noteRepeat(producerId) {
  repeatAt = producerId;
}

export function forgetRepeat() {
  repeatAt = null;
}
onSignOut(forgetRepeat);

/** @type {string | null} */
let giftAt = null;

/** @param {string} producerId */
export function noteGift(producerId) {
  giftAt = producerId;
}

export function forgetGift() {
  giftAt = null;
}
onSignOut(forgetGift);

/** Clearing the box on the form ends the mark; typing in it does not. @param {boolean} on */
export function keepGiftMark(on) {
  if (!on) forgetGift();
}

/** Whether this business's order sheet opens as a gift. @param {string} producerId */
export function opensAsGift(producerId) {
  return giftAt === producerId;
}

/** Whether this business's order sheet opens with the repeat ticked. @param {string} producerId */
export function opensRepeating(producerId) {
  return repeatAt === producerId;
}
