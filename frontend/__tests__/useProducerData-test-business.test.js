/**
 * Refs MEH-4467: a business hidden with «עסק בדיקה» (`noindex`) takes orders
 * from an admin only. The server-rendered page is anonymous, so the admin's
 * browser asks again; nobody else does, and no public business is read twice.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createElement } from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const apiGet = vi.fn();
vi.mock("@/lib/sentry-capture", () => ({ captureMessage: vi.fn(), captureException: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: { get: (...a) => apiGet(...a) } }));
vi.mock("@/lib/recently-viewed", () => ({ pushRecentlyViewed: vi.fn() }));
vi.mock("@/lib/contact-tracking", () => ({ trackProducerView: vi.fn() }));

vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const { useProducerData } = await import("@/app/[locale]/producer/[id]/hooks/useProducerData");
const { offeredSlots } = await import("@/lib/product-orders");
const { useOrderCart } = await import("@/lib/use-order-cart");
const { stashOrderAgain, takeOrderAgain } = await import("@/lib/order-again");

const SHOP = "1a000000-0000-4000-8000-000000000001";
const wrapper = ({ children }) =>
  createElement(NextIntlClientProvider, { locale: "he", messages: he, timeZone: "Asia/Jerusalem" }, children);

const HIDDEN = { id: "p1", name: "עסק בדיקה", noindex: true, takes_site_orders: false, locations: [] };
const PARAMS = { slug: "bdika" };
const OTHERS = { similar: [], nearby: [] };
const run = (initialProducer, isAdmin) =>
  renderHook((props) => useProducerData({ params: PARAMS, initialOtherBusinesses: OTHERS, ...props }), {
    initialProps: { initialProducer, isAdmin },
  });

describe("useProducerData — a hidden test business", () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiGet.mockResolvedValue({ data: { ...HIDDEN, takes_site_orders: true } });
  });

  it("opens ordering for an admin, also when the session is known only later", async () => {
    const { result, rerender } = run(HIDDEN, false);
    expect(apiGet).not.toHaveBeenCalled();
    rerender({ initialProducer: HIDDEN, isAdmin: true });
    await waitFor(() => expect(result.current.producer.takes_site_orders).toBe(true));
    expect(apiGet).toHaveBeenCalledWith("/producers/p1");
    expect(result.current.producer.name).toBe("עסק בדיקה");
  });

  it("reads nothing again for a customer, or for an admin on a public business", () => {
    // eslint-disable-next-line testing-library/render-result-naming-convention -- the hook's value, not a render result
    const guest = run(HIDDEN, false);
    // eslint-disable-next-line testing-library/render-result-naming-convention -- the hook's value, not a render result
    const publicPage = run({ ...HIDDEN, noindex: false }, true);
    expect(apiGet).not.toHaveBeenCalled();
    expect(guest.result.current.producer.takes_site_orders).toBe(false);
    expect(publicPage.result.current.producer.takes_site_orders).toBe(false);
  });
});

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

  it("the page's first «no orders» does not spend a waiting «order again»", () => {
    const line = { product_id: SHOP, variant_id: null, name: "חלה", variant_name: null, qty: 1 };
    const cart = (noindex) =>
      renderHook(() => useOrderCart({ id: SHOP, takes_site_orders: false, noindex }), { wrapper });
    stashOrderAgain(SHOP, [line]);
    cart(true);
    expect(takeOrderAgain(SHOP)).not.toBeNull();
    // The control: a public business that stopped taking orders does spend it.
    stashOrderAgain(SHOP, [line]);
    cart(false);
    expect(takeOrderAgain(SHOP)).toBeNull();
  });
});
