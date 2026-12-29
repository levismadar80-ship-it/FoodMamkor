// @ts-check
"use client";
/**
 * Module:   use-saved-carts
 * Purpose:  Every business cart saved in this browser, for the header's cart
 *           link (how many items) and the /cart page (one card per business).
 * Touches:  browser localStorage, through lib/order-cart-saved.js only; it
 *           re-reads when a cart is written in this tab (notifyClientStore)
 *           or in another one (the `storage` event).
 * Does NOT: read a menu or a business (each card on /cart does), or decide
 *           what is still orderable (lib/order-cart.js keepOrderable): the
 *           count leaves out what the last menu read noted.
 *           The server and the hydration draw no carts.
 * Related:  lib/order-cart-saved.js listSavedCarts, lib/use-client-store.js
 *           useStoredValue
 * History:  MEH-4069 follow-up 14/12/2026 (the cart page, Sapir «מאשרת»)
 */

import { useMemo } from "react";

import { listSavedCarts } from "@/lib/order-cart-saved";
import { pickedCount } from "@/lib/order-cart-picks";
import { useStoredValue } from "@/lib/use-client-store";

// useStoredValue needs a value that compares equal for the same storage, so
// the hook reads a string and parses it below.
const readCarts = () => JSON.stringify(listSavedCarts());
const NONE = "[]";

/** @returns {import("@/lib/order-cart-saved").SavedCart[]} */
export function useSavedCarts() {
  const raw = useStoredValue(readCarts, NONE);
  return useMemo(() => JSON.parse(raw), [raw]);
}

/**
 * Items in every saved cart together; 0 on the server and while hydrating.
 * Lines the last menu read found gone (`off`) are not counted.
 */
export function useSavedItemCount() {
  const carts = useSavedCarts();
  return carts.reduce((sum, { picks, off }) => sum + pickedCount(Object.fromEntries(Object.entries(picks).filter(([key]) => !off.includes(key)))), 0);
}
