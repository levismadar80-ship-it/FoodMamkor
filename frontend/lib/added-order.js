// @ts-check
/**
 * Module:   added-order
 * Purpose:  Hands the order the business just added (MEH-4200) from the add
 *           form to the orders tab: its id and status token, in memory only.
 * Touches:  nothing outside this JS module (no URL, no browser storage), so
 *           the token never reaches the address bar, history or a reload.
 * Does NOT: survive a reload (the notice is for right after the add).
 * Related:  lib/order-sheet.js addOwnerOrder (puts it),
 *           components/dashboard/orders/ManualOrderAdded.jsx (shows it).
 * History:  MEH-4200 (creation; the review found the earlier hash hand-off
 *           read the URL before the router had written it).
 */

import { useSyncExternalStore } from "react";

/** @typedef {{ id: string, token: string }} AddedOrder */

/** @type {AddedOrder | null} */
let added = null;
/** @type {Set<() => void>} */
const listeners = new Set();
/** @type {ReturnType<typeof setTimeout> | undefined} */
let pendingForget;

function tellListeners() {
  listeners.forEach((listener) => listener());
}

/** @param {AddedOrder} order */
export function rememberAddedOrder(order) {
  added = { id: order.id, token: order.token };
  tellListeners();
}

/** @param {() => void} listener */
function subscribeAddedOrder(listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function peekAddedOrder() {
  return added;
}

const NOTHING_ON_THE_SERVER = () => null;

/** The order just added, or null (always null in the server render). */
export function useAddedOrder() {
  return useSyncExternalStore(subscribeAddedOrder, peekAddedOrder, NOTHING_ON_THE_SERVER);
}

/** The notice is on screen again (a re-run effect): keep the order. */
export function keepAddedOrder() {
  clearTimeout(pendingForget);
}

/**
 * The notice left the screen. Forget on the next tick, so an effect that runs
 * again at once (React's dev double run, a kept page shown again) keeps it.
 */
export function forgetAddedOrderSoon() {
  clearTimeout(pendingForget);
  pendingForget = setTimeout(() => {
    added = null;
    tellListeners();
  }, 0);
}
