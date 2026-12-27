// @ts-check
/**
 * Module:   practice-order
 * Purpose:  «הזמנת ניסיון»: send the owner's practice order, take a step on it,
 *           and hand it from the order form to the practice screen.
 * Touches:  POST /producers/me/product-orders/practice(/quote). The server
 *           keeps nothing, so every step sends the order and all steps again.
 * Does NOT: survive a reload (kept in this module's memory only): the practice
 *           screen then opens the form again.
 * Related:  components/dashboard/practice/, components/public/OrderSheet.jsx,
 *           backend/app/services/product_order_practice.py
 * History:  MEH-4882 (creation).
 */

import { createContext, useContext } from "react";

import api from "@/lib/api";
import { onSignOut } from "@/lib/sign-out-cleanup";
import { act } from "@/lib/product-orders";

export const PRACTICE_PATH = "/producer/dashboard/orders/practice";

/** @typedef {{ action: string, [field: string]: any }} PracticeStep */
/** @typedef {{ order: Record<string, any>, steps: PracticeStep[], business: any, buyer: any }} Practice */

/** @type {Practice | null} */
let current = null;
// It holds a name, a phone and an address: gone with the session.
onSignOut(() => {
  current = null;
});

/** The practice order just sent, or null after a reload. */
export function peekPractice() {
  return current;
}

/**
 * @param {Record<string, any>} order @param {PracticeStep[]} steps
 * @returns {Promise<Practice>}
 */
export async function runPractice(order, steps) {
  const { data } = await api.post("/producers/me/product-orders/practice", { order, steps });
  current = { order, steps, business: data.business, buyer: data.buyer };
  return current;
}

/**
 * The order form's send: where to go next.
 * @param {Record<string, any>} body
 */
export async function sendPractice(body) {
  await runPractice(body, []);
  return PRACTICE_PATH;
}

/** The actions the practice route takes; the other buttons are not offered. */
export const PRACTICE_ACTIONS = ["confirm", "decline", "ready", "handed"];

/** @typedef {typeof act} OrderAct */
const PracticeActContext = createContext(/** @type {OrderAct | null} */ (null));
export const PracticeActProvider = PracticeActContext.Provider;

/** @returns {boolean} true inside the practice screen. */
export function useInPractice() {
  return useContext(PracticeActContext) !== null;
}

/** What an order button calls: the real move, or the practice one. @returns {OrderAct} */
export function useOrderAct() {
  return useContext(PracticeActContext) ?? act;
}
