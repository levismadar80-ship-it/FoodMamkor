/**
 * MEH-4232 — what a pickup host and a driver see behind the link.
 *
 * Matrix: 0 / 1 / many orders; host vs driver; a dead link; a failed read
 * (first load, and a refresh that keeps the list on screen); the list reads
 * itself again every minute and on return to the tab (MEH-4467).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
import api from "@/lib/api";
import HandoverListClient from "@/app/[locale]/order/handover/HandoverListClient";

const TOKEN = "a".repeat(43);

function order(over = {}) {
  return {
    customer_name: "דנה", fulfilment: "pickup",
    slot_start: "2026-12-04T07:00:00Z", slot_end: "2026-12-04T08:00:00Z", time_coordinated: false,
    handover_start: null, handover_end: null,
    items: [{ name: "חלה", variant_name: null, options: [], qty: 2, price_unit: "unit" }],
    is_custom: false, guests: null, collect_agorot: 5600, collect_is_estimate: false,
    pickup_code: "4821", customer_phone: null, delivery_address: null, delivery_city: null,
    ...over,
  };
}
const drop = (over = {}) => order({
  customer_name: "זהבה כהן", fulfilment: "delivery", pickup_code: null, customer_phone: "972504444444",
  delivery_address: "הנביאים 3", delivery_city: "חיפה", ...over,
});
const list = (over = {}) => ({
  data: { business_name: "המאפייה", day: "2026-12-04", fulfilment: "pickup", place_label: "נקודה א", expires_at: "2026-12-05T10:00:00Z", orders: [order()], ...over },
});

function show(hash = `#t=${TOKEN}`) {
  window.history.replaceState(null, "", `/he/order/handover${hash}`);
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <HandoverListClient />
    </NextIntlClientProvider>,
  );
}

// Braces on purpose: vitest calls a function that beforeEach returns.
beforeEach(() => { vi.mocked(api.post).mockReset(); });
afterEach(() => window.history.replaceState(null, "", "/"));

describe("HandoverListClient", () => {
  it("a pickup host: name, code, items and the sum; no phone, no address", async () => {
    vi.mocked(api.post).mockResolvedValue(list());
    show();
    const row = await screen.findByTestId("handover-row");
    expect(row).toHaveTextContent("דנה");
    expect(row).toHaveTextContent("חלה");
    expect(screen.getByTestId("handover-code")).toHaveTextContent("4821");
    expect(screen.getByTestId("handover-collect")).toHaveTextContent("56");
    expect(screen.getByTestId("handover-count")).toHaveTextContent("הזמנה אחת ברשימה");
    expect(screen.queryByTestId("handover-call")).toBeNull();
    expect(screen.queryByTestId("handover-address")).toBeNull();
    expect(screen.getByTestId("handover-list")).toHaveAttribute("data-clarity-mask", "true");
    expect(api.post).toHaveBeenCalledWith("/product-orders/handover-list", { token: TOKEN }, { _noAuth: true });
  });

  it("a driver with a gift: the recipient's landline, and nothing to collect", async () => {
    vi.mocked(api.post).mockResolvedValue(list({ fulfilment: "delivery", orders: [drop({ is_gift: true, collect_agorot: null, customer_phone: "97248123456" })] }));
    show();
    expect(await screen.findByTestId("handover-gift")).toHaveTextContent("מתנה · לא לגבות במסירה");
    expect(screen.queryByTestId("handover-paid")).toBeNull();
    expect(screen.getByTestId("handover-call")).toHaveTextContent("04-812-3456");
  });

  it("a driver: phone, address and navigation, in driving order; a paid order says so", async () => {
    vi.mocked(api.post).mockResolvedValue(list({
      fulfilment: "delivery", place_label: "אזור צפון",
      orders: [drop({ customer_name: "תמר", delivery_city: "עכו" }), drop({ collect_agorot: null, pickup_code: "4821" })],
    }));
    show();
    const rows = await screen.findAllByTestId("handover-row");
    expect(rows.map((row) => /זהבה כהן|תמר/.exec(row.textContent)?.[0])).toEqual(["זהבה כהן", "תמר"]);
    expect(rows[0]).toHaveTextContent("הנביאים 3");
    expect(screen.getAllByTestId("handover-call")[0]).toHaveAttribute("href", "tel:+972504444444");
    expect(screen.getAllByTestId("handover-collect")).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("שולם, אין מה לגבות");
    // Sapir 27/12: the driver sees the code the buyer was told to say; an
    // order the business typed in has none.
    expect(screen.getAllByTestId("handover-code")).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("4821");
    expect(screen.getByTestId("handover-count")).toHaveTextContent("שתי הזמנות ברשימה");
  });

  it("an empty list says so and can be refreshed", async () => {
    vi.mocked(api.post).mockResolvedValueOnce(list({ orders: [] })).mockResolvedValue(list());
    show();
    expect(await screen.findByTestId("handover-empty")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("handover-refresh"));
    expect(await screen.findByTestId("handover-row")).toBeInTheDocument();
  });

  it("a refusal that passes keeps the driver's list", async () => {
    vi.mocked(api.post).mockResolvedValueOnce(list()).mockRejectedValueOnce({ response: { status: 403 } });
    show();
    fireEvent.click(await screen.findByTestId("handover-refresh"));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId("handover-list")).toBeInTheDocument();
    expect(screen.queryByTestId("handover-dead")).toBeNull();
  });

  it("a dead link says to ask for a new one", async () => {
    vi.mocked(api.post).mockRejectedValue({ response: { status: 404 } });
    show();
    expect(await screen.findByTestId("handover-dead")).toHaveTextContent("בקשו מבית העסק לשלוח לכם קישור חדש לרשימה");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("link", { name: "חזרה לדף הבית" })).toBeInTheDocument();
  });

  it("an address with no token says the same and asks the server nothing", async () => {
    show("");
    expect(await screen.findByTestId("handover-dead")).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("a server fault keeps the list on screen; a link stopped meanwhile takes it off", async () => {
    vi.mocked(api.post).mockResolvedValueOnce(list()).mockRejectedValueOnce({ response: { status: 503 } }).mockRejectedValueOnce({ response: { status: 404 } });
    show();
    await screen.findByTestId("handover-row");
    fireEvent.click(screen.getByTestId("handover-refresh"));
    expect(await screen.findByTestId("handover-failed")).toBeInTheDocument();
    expect(screen.getByTestId("handover-row")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("handover-refresh"));
    expect(await screen.findByTestId("handover-dead")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId("handover-row")).toBeNull());
  });

  it("the skip link keeps the list; a second link in the same tab replaces it", async () => {
    vi.mocked(api.post).mockResolvedValueOnce(list()).mockResolvedValueOnce(list({ orders: [order({ customer_name: "נועם" })] }));
    show();
    await screen.findByTestId("handover-row");
    const goTo = (hash) => { window.history.replaceState(null, "", `/he/order/handover${hash}`); fireEvent(window, new HashChangeEvent("hashchange")); };
    goTo("#main-content");
    expect(screen.getByTestId("handover-row")).toHaveTextContent("דנה");
    expect(api.post).toHaveBeenCalledTimes(1);
    goTo(`#t=${"b".repeat(43)}`);
    expect(screen.queryByTestId("handover-row")).toBeNull();
    expect(await screen.findByText("נועם")).toBeInTheDocument();
  });

  it("a slow answer for the first link never lands on the second", async () => {
    let slow = (_got) => {};
    vi.mocked(api.post).mockReturnValueOnce(new Promise((done) => { slow = done; })).mockResolvedValueOnce(list({ orders: [order({ customer_name: "נועם" })] }));
    show();
    window.history.replaceState(null, "", `/he/order/handover#t=${"b".repeat(43)}`);
    fireEvent(window, new HashChangeEvent("hashchange"));
    await screen.findByText("נועם");
    await act(async () => { slow(list()); });
    expect(screen.getByTestId("handover-row")).toHaveTextContent("נועם");
  });

  it("a first read that fails offers a retry", async () => {
    vi.mocked(api.post).mockRejectedValueOnce(new Error("offline")).mockResolvedValue(list());
    show();
    await screen.findByTestId("handover-failed");
    fireEvent.click(screen.getByTestId("handover-retry"));
    expect(await screen.findByTestId("handover-row")).toBeInTheDocument();
    expect(screen.queryByTestId("handover-failed")).toBeNull();
  });

  describe("reads itself again while it is open", () => {
    const seen = (value) => Object.defineProperty(document, "visibilityState", { configurable: true, value });
    const minute = () => act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
    afterEach(() => { vi.useRealTimers(); delete document.visibilityState; });

    it("an order that joined shows with no tap; a failed check keeps the list, and the next one clears the message", async () => {
      vi.mocked(api.post).mockResolvedValueOnce(list()).mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValue(list({ orders: [order(), order({ customer_name: "נועם" })] }));
      show();
      await screen.findByTestId("handover-row");
      await minute();
      expect(screen.getByTestId("handover-failed")).toBeInTheDocument();
      expect(screen.getAllByTestId("handover-row")).toHaveLength(1);
      await minute();
      expect(screen.getAllByTestId("handover-row")).toHaveLength(2);
      expect(screen.queryByTestId("handover-failed")).toBeNull();
    });

    it("asks nothing while the tab is hidden, and once on return", async () => {
      vi.mocked(api.post).mockResolvedValue(list());
      show();
      await screen.findByTestId("handover-row");
      seen("hidden");
      await minute();
      expect(api.post).toHaveBeenCalledTimes(1);
      seen("visible");
      await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
      expect(api.post).toHaveBeenCalledTimes(2);
    });

    it("a link that stopped takes the list off and ends the checks", async () => {
      vi.mocked(api.post).mockResolvedValueOnce(list()).mockRejectedValue({ response: { status: 404 } });
      show();
      await screen.findByTestId("handover-row");
      await minute();
      expect(screen.getByTestId("handover-dead")).toBeInTheDocument();
      await minute();
      expect(api.post).toHaveBeenCalledTimes(2);
    });
  });
});
