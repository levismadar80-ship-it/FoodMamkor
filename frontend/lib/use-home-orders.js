// @ts-check
"use client";

/**
 * Module:   use-home-orders
 * Purpose:  The signed-in buyer's product orders for the home page
 *           (MEH-4697): the running ones for the «הזמנה פעילה» bar and the
 *           «להזמין שוב» shelf, plus `reserve`, which holds the shelf's height
 *           while the list loads for a browser whose shelf had cards last
 *           visit, so nothing under it jumps (MEH-2743's favorites pattern).
 * Touches:  GET /users/me/product-orders (product_order_buyer.py) — the read
 *           «ההזמנות שלי» makes; browser localStorage `order_again_hint`.
 * Does NOT: decide which orders show (lib/home-orders.js) or draw them
 *           (app/[locale]/home/HomeOrderAgain.jsx). Group buys and surprise
 *           bags are not here: they have no «להזמין שוב».
 * History:  MEH-4697 (creation)
 */

import { useEffect } from "react";
import { useAuth } from "@/lib/auth-context";
import { useUserApi } from "@/lib/use-api";
import { notifyClientStore, useStoredValue } from "@/lib/use-client-store";
import { ListOwnOrdersUsersMeProductOrdersGetResponse } from "@/lib/generated/api.zod";
import { activeOrders, orderAgainList } from "@/lib/home-orders";
import { clearOrderAgainHint, ORDER_AGAIN_HINT_KEY } from "@/lib/order-again-hint";

// Key + value must match ORDER_AGAIN_PREPAINT_SCRIPT in HomeOrderAgain.jsx.
export { ORDER_AGAIN_HINT_KEY };

/** Rule 19: a body that does not parse is no orders, never a broken page. @param {any} body */
function parseOrders(body) {
  const parsed = ListOwnOrdersUsersMeProductOrdersGetResponse.safeParse(body);
  return parsed.success ? parsed.data.orders : [];
}

// Signed out (no token) reads as no hint, the same condition as the
// pre-paint script, so a visit whose session ended holds no empty shelf.
const readHint = () =>
  // eslint-disable-next-line no-restricted-syntax -- same condition as ORDER_AGAIN_PREPAINT_SCRIPT; covered by e2e/flows/50-returning-visitor-no-shift.spec.ts
  Boolean(globalThis.localStorage.getItem("token")) && globalThis.localStorage.getItem(ORDER_AGAIN_HINT_KEY) === "1";

/** @param {boolean} on */
function writeHint(on) {
  try {
    if (on) globalThis.localStorage.setItem(ORDER_AGAIN_HINT_KEY, "1");
    else globalThis.localStorage.removeItem(ORDER_AGAIN_HINT_KEY);
    notifyClientStore();
  } catch {
    // Private mode: no hint, the shelf simply appears when it loads.
  }
}

export function useHomeOrders() {
  const { user, loading } = useAuth();
  const hint = useStoredValue(readHint, false);
  // 404 = ordering is off on this deployment: nobody has orders.
  const { data, error } = useUserApi("/users/me/product-orders", { transform: parseOrders, view: "home-orders" });
  const orders = Array.isArray(data) ? data : [];
  const again = orderAgainList(orders);
  const settled = Boolean(data) || Boolean(error) || (!loading && !user);

  useEffect(() => {
    if (!loading && !user) {
      // readHint masks the raw bit without a session, so comparing Boolean
      // snapshots here cannot remove a legacy bit left by an older session.
      clearOrderAgainHint();
      return;
    }
    if (!settled) return;
    if (hint !== (again.length > 0)) writeHint(again.length > 0);
  }, [loading, user, settled, hint, again.length]);

  return {
    active: activeOrders(orders),
    again,
    reserve: hint && !settled,
  };
}
