/**
 * Module:   _persona-shared
 * Purpose:  What the persona-day specs share (MEH-3962, Sapir 9/12: test the
 *           orders tools as real businesses of each kind would use them): the
 *           seeded farm and cake maker, and a buyer who orders through the
 *           same API the order sheet calls.
 * Touches:  /api/auth/login (one buyer login per run), the buyer order routes.
 * Does NOT: seed anything — backend/scripts/seed_persona_demos.py does, on the
 *           PR run's local DB only.
 * Related:  flows/_delivery-days-shared.ts (signedInContext, the same login) ·
 *           backend/scripts/seed_persona_demos.py (BUYERS, buyer_email).
 * History:  MEH-3962 (creation, 15/12/2026).
 */
import type { Browser, BrowserContext } from "@playwright/test";
import { test, expect } from "./_cloudinary-stub";
import { signedInContext, tokenOf } from "./_delivery-days-shared";

export const FARM = { slug: "farm-by-weight-demo", owner: "farm-owner@example.com" };
export const CAKE = { slug: "cake-order-demo", owner: "cake-owner@example.com" };

/** Spec 75 takes buyers 0-9, spec 76 buyers 10-19 (the seed's BUYERS = 20). */
const PER_SPEC = 10;
export const FARM_BUYERS = 0;
export const CAKE_BUYERS = 10;

export type Buyer = { context: BrowserContext; headers: Record<string, string>; phone: string };

/**
 * A seeded buyer with a verified phone, one per repeat of the spec: that phone
 * orders without a WhatsApp code only 3 times an hour (_codeless_orders_left),
 * and a burn-in repeats a spec ten times.
 */
export async function buyerFor(browser: Browser, origin: string, first: number): Promise<Buyer> {
  const n = first + (test.info().repeatEachIndex % PER_SPEC);
  const password = process.env.DEMO_CONSUMER_PASSWORD || "";
  expect(password, "DEMO_CONSUMER_PASSWORD must be set for the persona buyers").not.toBe("");
  const email = `persona-buyer-${String(n).padStart(2, "0")}@example.com`;
  const context = await signedInContext(browser, origin, { email, password });
  const headers = { Authorization: `Bearer ${await tokenOf(context)}` };
  return { context, headers, phone: `05000001${String(n).padStart(2, "0")}` };
}

/** The buyer's own view of one order, as «ההזמנות שלי» reads it. */
export async function buyerOrder(buyer: Buyer, id: string) {
  const res = await buyer.context.request.get("/api/users/me/product-orders", { headers: buyer.headers });
  expect(res.status(), await res.text()).toBe(200);
  const { orders } = (await res.json()) as { orders: { id: string; status: string; final_total_agorot: number | null }[] };
  const order = orders.find((o) => o.id === id);
  expect(order, `order ${id} in the buyer's list`).toBeTruthy();
  return order!;
}
