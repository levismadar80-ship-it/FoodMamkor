/** Refs MEH-4467: ordering at a business hidden with «עסק בדיקה», for an admin only. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createElement } from "react";
import { renderHook } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const apiGet = vi.fn();
vi.mock("@/lib/sentry-capture", () => ({ captureMessage: vi.fn(), captureException: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: { get: (...a) => apiGet(...a) } }));

vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const { offeredSlots } = await import("@/lib/product-orders");
const { useOrderCart } = await import("@/lib/use-order-cart");
const { stashOrderAgain, takeOrderAgain } = await import("@/lib/order-again");

const SHOP = "1a000000-0000-4000-8000-000000000001";
const wrapper = ({ children }) =>
  createElement(NextIntlClientProvider, { locale: "he", messages: he, timeZone: "Asia/Jerusalem" }, children);

describe("ordering at a hidden test business", () => {
  // Braces on purpose: vitest calls whatever a hook returns as its cleanup.
  beforeEach(() => {
    apiGet.mockReset();
  });

  it("the owner proposing another hour gets the slots of the owner's own preview", async () => {
    const slot = { start: "2026-12-27T08:00:00Z", end: "2026-12-27T09:00:00Z", fulfilment: "pickup", full: false, alcohol_ok: false };
    apiGet.mockImplementation((url) =>
      url === "/producers/me/order-menu/preview"
        ? Promise.resolve({ data: { producer_id: SHOP, min_order_agorot: null, cancel_cutoff_hours: 12, lead_time_hours: 24, business_id_number: "512345678", products: [], slots: [slot] } })
        : Promise.reject(Object.assign(new Error("404"), { response: { status: 404 } })),
    );
    const slots = await offeredSlots(SHOP);
    expect(slots.map((s) => s.start)).toEqual([slot.start]);
    expect(apiGet.mock.calls.map(([url]) => url)).toEqual([`/producers/${SHOP}/order-menu`, "/producers/me/order-menu/preview"]);
  });

  it("a hidden business that takes no orders spends a waiting «order again», as every business does", () => {
    const line = { product_id: SHOP, variant_id: null, name: "חלה", variant_name: null, qty: 1 };
    stashOrderAgain(SHOP, [line]);
    renderHook(() => useOrderCart({ id: SHOP, takes_site_orders: false }), { wrapper });
    expect(takeOrderAgain(SHOP)).toBeNull();
  });
});
