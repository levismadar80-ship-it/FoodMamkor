// @ts-check
// MEH-4858: a pending order's card that comes on the business's screen tells
// the server once, in one request for the cards seen together; an accepted
// order's card tells nothing.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(async () => ({ data: { seen: 1 } })), put: vi.fn() } }));

import api from "@/lib/api";
import OrderCard from "@/components/dashboard/orders/OrderCard";
import OrdersWaiting from "@/components/dashboard/orders/OrdersWaiting";
import { resetOrderSeenForTest } from "@/lib/use-order-seen";

const BATCH_WAIT_MS = 1000; // past the hook's 800 ms batch
/** @type {{ cb: IntersectionObserverCallback, el: Element | null, threshold: unknown }[]} */
let observers = [];

beforeEach(() => {
  vi.useFakeTimers();
  observers = [];
  resetOrderSeenForTest();
  vi.mocked(api.post).mockClear();
  vi.stubGlobal("IntersectionObserver", class {
    /** @param {IntersectionObserverCallback} cb @param {IntersectionObserverInit} [init] */
    constructor(cb, init) { this.entry = { cb, el: null, threshold: init?.threshold }; observers.push(this.entry); }
    /** @param {Element} el */
    observe(el) { this.entry.el = el; }
    disconnect() {}
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** @param {string} id @param {string} status */
function order(id, status) {
  const start = new Date(Date.now() + 3600000).toISOString(); // eslint-disable-line no-magic-numbers -- an hour ahead
  return {
    id, status, fulfilment: "pickup", slot_start: start, slot_end: start,
    items: [{ name: "חלה", qty: 1, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
    estimated_total_agorot: 2800, final_total_agorot: null, delivery_fee_agorot: 0,
    customer_name: "נועה", customer_phone: "972501234567", delivery_address: null, delivery_city: null,
    place_label: null, note: null, expires_at: null, age_declared: false, has_estimate: false, paid_at: null,
  };
}

/** @param {ReturnType<typeof order>[]} orders */
function show(orders) {
  return render(
    <NextIntlClientProvider locale="he" messages={he}>
      <ul>{orders.map((o) => <OrderCard key={o.id} order={o} onChanged={() => {}} />)}</ul>
    </NextIntlClientProvider>,
  );
}

function onScreen(isIntersecting = true) {
  act(() => {
    for (const o of observers) o.cb([/** @type {any} */ ({ isIntersecting, target: o.el })], /** @type {any} */ (null));
    vi.advanceTimersByTime(BATCH_WAIT_MS);
  });
}

describe("a pending order on the business's screen", () => {
  it("sends the pending cards in one request, and an accepted one not at all", () => {
    show([order("a", "pending"), order("b", "pending"), order("c", "confirmed")]);
    expect(observers).toHaveLength(2);
    onScreen();
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledWith("/producers/me/product-orders/seen", { order_ids: ["a", "b"] });
  });

  it("counts the closed rows of «מחכות לטיפול» too, not only the open card", () => {
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <OrdersWaiting orders={[order("a", "pending"), order("b", "pending")]} onChanged={() => {}} payLink={null} />
      </NextIntlClientProvider>,
    );
    expect(screen.getAllByTestId("orders-waiting-row")).toHaveLength(1);
    onScreen();
    expect(api.post).toHaveBeenCalledWith("/producers/me/product-orders/seen", { order_ids: ["a", "b"] });
  });

  it("does not send the same order again when the card is drawn again", () => {
    const { unmount } = show([order("a", "pending")]);
    onScreen();
    unmount();
    show([order("a", "pending")]);
    onScreen();
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it("sends nothing while the card is off screen", () => {
    show([order("a", "pending")]);
    expect(observers[0].threshold).toBe(0.5); // eslint-disable-line no-magic-numbers -- half the card
    onScreen(false); // the browser's first report, for a card below the fold
    expect(api.post).not.toHaveBeenCalled();
  });

  it("tries again the next time the card is drawn when the request failed", async () => {
    vi.mocked(api.post).mockRejectedValueOnce(new Error("offline"));
    const { unmount } = show([order("a", "pending")]);
    onScreen();
    await vi.advanceTimersByTimeAsync(0); // the refused request comes back
    unmount();
    show([order("a", "pending")]);
    onScreen();
    expect(api.post).toHaveBeenCalledTimes(2);
  });
});
