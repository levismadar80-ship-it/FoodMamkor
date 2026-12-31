// @ts-check
"use client";
/**
 * Module:   HomeOpenCart
 * Purpose:  One row on the home page for a cart she started and did not send:
 *           whose it is, and the way back to its order window. Guests too.
 * Touches:  browser localStorage through lib/use-saved-carts.js. The row and its
 *           read of the business load only where there is a cart: most visitors
 *           have none (e2e/flows/60-first-load-js-budget.spec.ts).
 * Does NOT: list every cart (/cart does) or check the menu: the business page
 *           does that when the cart opens.
 * States:   server HTML: the row's room, shown before the first paint only
 *           where this browser holds a cart (html[data-has-cart]) · 0 carts:
 *           nothing · 1 or many: the one changed last that can be ordered: a
 *           business that can't be read, stopped taking orders here or is on a
 *           vacation with no return date is passed over · none left: nothing.
 * Related:  HomeOpenCartRow.jsx (the row), HomeOrderAgain.jsx (the row after it), docs/decisions/ADR-046
 * History:  Refs MEH-4069 (creation, 30/12/2026, Sapir «כל ארבע התוספות»)
 */

import dynamic from "next/dynamic";

import { optionalChunk } from "@/lib/optional-chunk";
import { useHydrated } from "@/lib/use-client-store";
import { useSavedCarts } from "@/lib/use-saved-carts";
import OpenCartRoom, { canGoBackTo } from "./HomeOpenCartRoom";

const HomeOpenCartRow = dynamic(optionalChunk(() => import("./HomeOpenCartRow"), "HomeOpenCartRow"), { ssr: false, loading: () => <OpenCartRoom /> });

export default function HomeOpenCart() {
  const hydrated = useHydrated();
  const carts = useSavedCarts().filter(canGoBackTo);
  if (!hydrated) return <OpenCartRoom className="home-open-cart-room" />;
  return carts.length > 0 ? <HomeOpenCartRow carts={carts} /> : null;
}
