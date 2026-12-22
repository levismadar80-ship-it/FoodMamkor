// @ts-check
// MEH-4651: an open «הזמנות» tab rings once when a new order arrives.
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import he from "../messages/he.json";

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
const pendingPage = vi.fn();
const loadOrders = vi.fn();
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { role: "producer", producer_id: "p-1" } }) }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  Link: ({ href, children, ...rest }) => React.createElement("a", { href, ...rest }, children),
}));
vi.mock("@/lib/product-orders", async (importActual) => ({
  ...(await importActual()),
  loadPendingPage: (...args) => pendingPage(...args),
  loadOrders: (...args) => loadOrders(...args),
}));

import useOrdersLive from "@/lib/use-orders-live";
import { isRingOn, setRingOn } from "@/lib/order-ring";
import OrdersPage from "@/app/[locale]/producer/dashboard/orders/page";

const order = (id = 1, status = "pending") => ({ id, status });
// MEH-3816 (#27): a full settings row, so the page reaches its tabs (the
// owner's switch is in «הגדרות»). A partial one failed the schema, which
// left the page on its header; the switch above the tabs hid that.
const SETTINGS = {
  producer_id: "11111111-1111-4111-8111-111111111111",
  alcohol_licensed: false,
  enabled: true,
  business_id_number: "512345678",
  auto_confirm: false,
  auto_confirm_slot_cap: null,
  shabbat_observant: false,
  min_order_agorot: null,
  slot_minutes: 60,
  lead_time_hours: 24,
  cancel_cutoff_hours: 24,
};

/** @param {{ orders: any[] | null, onFresh: (o: any[]) => void }} props */
function Probe({ orders, onFresh }) {
  useOrdersLive(orders, onFresh);
  return null;
}

const oscillatorStart = vi.fn();
let hidden = false;
// lib/order-ring keeps one AudioContext for the page, so the fake reads its
// state from here: each test sets where it starts and what resume() reaches.
let audioState = "running";
let resumeTo = "running";
beforeEach(() => {
  vi.useFakeTimers();
  hidden = false;
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (hidden ? "hidden" : "visible") });
  window.localStorage.clear();
  pendingPage.mockReset();
  loadOrders.mockReset();
  oscillatorStart.mockReset();
  audioState = "running";
  resumeTo = "running";
  class FakeAudioContext {
    get state() {
      return audioState;
    }
    currentTime = 0;
    destination = {};
    resume() {
      audioState = resumeTo;
      return Promise.resolve();
    }
    createOscillator() {
      return { frequency: {}, connect() {}, start: oscillatorStart, stop() {} };
    }
    createGain() {
      return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} };
    }
  }
  /** @type {any} */ (window).AudioContext = FakeAudioContext;
});
afterEach(() => {
  vi.useRealTimers();
});

/** One minute check with the server holding `pending`, board knowing `known`. */
async function minuteCheck(known, pending, { ring = true } = {}) {
  setRingOn(ring);
  pendingPage.mockResolvedValue({ total: pending.length, orders: pending });
  loadOrders.mockResolvedValue(pending);
  render(React.createElement(Probe, { orders: known, onFresh: vi.fn() }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60_000);
  });
}

describe("isRingOn / setRingOn", () => {
  it("round-trips through localStorage and defaults to off", () => {
    expect(isRingOn()).toBe(false);
    setRingOn(true);
    expect(isRingOn()).toBe(true);
    // eslint-disable-next-line no-restricted-syntax -- a test reads the stored value it set
    expect(window.localStorage.getItem("mehamakor.orderRing")).toBe("1");
    setRingOn(false);
    expect(isRingOn()).toBe(false);
  });

  it("stays silent when storage throws", () => {
    const spy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(isRingOn()).toBe(false);
    spy.mockRestore();
  });
});

describe("the ring on a new order", () => {
  it("rings once when a new pending id appears, even for two new orders", async () => {
    await minuteCheck([order(1)], [order(1), order(8), order(9)]);
    // Two tones = two oscillators; one ring, not one per order.
    expect(oscillatorStart).toHaveBeenCalledTimes(2);
  });

  it("does not ring on the first load (orders null, nothing asked)", async () => {
    setRingOn(true);
    render(React.createElement(Probe, { orders: null, onFresh: vi.fn() }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(pendingPage).not.toHaveBeenCalled();
    expect(oscillatorStart).not.toHaveBeenCalled();
  });

  it("does not ring when an order only leaves", async () => {
    await minuteCheck([order(1), order(2)], [order(1)]);
    expect(loadOrders).toHaveBeenCalledTimes(1);
    expect(oscillatorStart).not.toHaveBeenCalled();
  });

  it("does not ring when the ring is off", async () => {
    await minuteCheck([order(1)], [order(1), order(9)], { ring: false });
    expect(loadOrders).toHaveBeenCalledTimes(1);
    expect(oscillatorStart).not.toHaveBeenCalled();
  });

  it("keeps checking a hidden tab when the ring is on, not when it is off", async () => {
    hidden = true;
    await minuteCheck([order(1)], [order(1), order(9)]);
    expect(oscillatorStart).toHaveBeenCalledTimes(2);
    pendingPage.mockClear();
    window.localStorage.clear();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(pendingPage).not.toHaveBeenCalled();
  });
});

describe("the toggle on the orders page", () => {
  it("switches aria-checked, stores the choice and rings once when turned on", async () => {
    vi.useRealTimers();
    loadOrders.mockResolvedValue([]);
    apiMock.get.mockImplementation((url) => {
      if (url === "/producers/me/order-settings") return Promise.resolve({ data: SETTINGS });
      if (url === "/producers/me/order-windows") return Promise.resolve({ data: { windows: [] } });
      if (url === "/producers/me/products/ordering") return Promise.resolve({ data: { products: [] } });
      return Promise.resolve({ data: [] });
    });
    render(
      React.createElement(NextIntlClientProvider, { locale: "he", messages: he, timeZone: "Asia/Jerusalem", onError: () => {} }, React.createElement(OrdersPage)),
    );
    // MEH-3816 (#27): the owner's switch is in «הגדרות».
    fireEvent.click(await screen.findByTestId("orders-section-tab-settings"));
    const toggle = await screen.findByRole("switch", { name: he.dashboard.producer.orders.ring_toggle });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(isRingOn()).toBe(true);
    await waitFor(() => expect(oscillatorStart).toHaveBeenCalledTimes(2));
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("false"));
    expect(isRingOn()).toBe(false);
    expect(oscillatorStart).toHaveBeenCalledTimes(2);
  });
});

describe("audio the browser has not unlocked yet", () => {
  it("plays nothing while the context is suspended, so no late burst follows a tap", async () => {
    audioState = "suspended";
    resumeTo = "suspended"; // no gesture yet: resume() does not start it
    await minuteCheck([], [{ id: "o1", status: "pending" }]);
    expect(pendingPage).toHaveBeenCalled(); // control: the check ran and saw a new order
    expect(oscillatorStart).not.toHaveBeenCalled();
  });

  it("a tap anywhere after a reload unlocks it (touchend counts, pointerdown does not)", async () => {
    vi.useRealTimers();
    audioState = "suspended";
    resumeTo = "running";
    setRingOn(true); // she turned it on before the reload
    loadOrders.mockResolvedValue([]);
    render(
      React.createElement(NextIntlClientProvider, { locale: "he", messages: he, timeZone: "Asia/Jerusalem", onError: () => {} }, React.createElement(OrdersPage)),
    );
    // The page is up (its switch sits in the closed «הגדרות» tab, MEH-3816);
    // no tab click here, since a click is itself a gesture that unlocks audio.
    await screen.findByTestId("orders-ring-toggle");
    fireEvent.pointerDown(window);
    await Promise.resolve();
    expect(audioState).toBe("suspended");
    fireEvent.touchEnd(window);
    await waitFor(() => expect(audioState).toBe("running"));
  });
});
