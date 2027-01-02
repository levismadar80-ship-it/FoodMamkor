/**
 * 23/12/2026 (Sapir): the order page moves by itself when the business
 * answers, and the logo's flower opens once over «נשלחה» for an order that
 * was sent just now. Real he.json.
 * Cells: changed / same answer; hidden tab; ended order; a dialog open; an
 * answer older than the buyer's own cancel; a failed read; a dead link; two
 * reads at once. The mark: this order, another order, a second visit.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { SWRConfig } from "swr";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => null, useAuth: () => ({ user: null }) }));
vi.mock("@/lib/save-bloom", () => ({ playSaveBloom: vi.fn() }));

import api from "@/lib/api";
import OrderStatusClient from "@/app/[locale]/order/[id]/OrderStatusClient";
import { markOrderSent, takeOrderSent } from "@/lib/order-sent-mark";
import { playSaveBloom } from "@/lib/save-bloom";
import { notFound } from "next/navigation";

const ID = "0a000000-0000-4000-8000-00000000000a";
const OTHER = "0a000000-0000-4000-8000-00000000000b";
const TOKEN = "t".repeat(43);
const EVERY = 30_000;
const text = he.order_status;

const order = (over = {}) => ({
  id: ID, producer_id: "7e57a6f0-0000-4000-8000-000000000007", status: "pending", fulfilment: "pickup",
  slot_start: "2026-11-20T07:00:00Z", slot_end: "2026-11-20T08:00:00Z",
  items: [{ name: "חלה", qty: 2, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
  estimated_total_agorot: 5600, final_total_agorot: null, delivery_fee_agorot: 0, delivery_city: null,
  customer_name: "דנה", note: null, proposal: null, created_at: "2026-11-18T10:00:00Z",
  expires_at: "2026-11-18T18:00:00Z", producer_name: "המאפייה של רותי", pickup_address: null,
  phone_masked: "••••••••••67", pickup_code: null, can_cancel: true, ...over,
});

const answer = (over) => vi.mocked(api.post).mockResolvedValue({ data: order(over) });
const mount = async (cache = new Map()) => {
  window.location.hash = `#t=${TOKEN}`;
  const view = render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <SWRConfig value={{ provider: () => cache }}>
        <OrderStatusClient orderId={ID} />
      </SWRConfig>
    </NextIntlClientProvider>,
  );
  await wait(0);
  return view;
};
const wait = (ms = EVERY) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const status = () => screen.getByTestId("order-status").dataset.status;
const seeTab = (visible) => act(async () => {
  Object.defineProperty(document, "visibilityState", { configurable: true, value: visible ? "visible" : "hidden" });
  document.dispatchEvent(new Event("visibilitychange"));
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.mocked(api.get).mockRejectedValue(new Error("no business in this test"));
  answer();
});
afterEach(() => {
  vi.useRealTimers();
  delete document.visibilityState;
  takeOrderSent(ID);
});

describe("the page follows the order", () => {
  it("moves to «אושרה» without a refresh, and says so to a screen reader", async () => {
    await mount();
    expect(screen.getByTestId("order-news").textContent).toBe("");
    expect(screen.getByTestId("order-progress-line-confirmed").style.transform).toBe("scaleX(0)");
    answer({ status: "confirmed", pickup_code: "4821" });
    await wait();
    expect(status()).toBe("confirmed");
    expect(screen.getByTestId("order-progress-line-confirmed").style.transform).toBe("scaleX(1)");
    expect(screen.getByTestId("order-news").textContent).toBe(text.confirmed);
  });

  it.each([
    ["accepted", "confirmed", []],
    ["declined", "confirmed", []],
    ["declined", "ready", [text.ready]],
  ])("a request to move that was %s, now %s: the page and a screen reader hear it (MEH-4467)", async (said, now, first) => {
    const waiting = { status: "waiting", slot_start: null, slot_end: null, address: true };
    answer({ status: "confirmed", change_request: waiting });
    await mount();
    answer({ status: now, change_request: { status: said } });
    await wait();
    expect(screen.getByTestId("order-news").textContent).toBe([...first, text.ask_change[said]].join(". "));
    expect(screen.getByTestId("order-change-request")).toHaveTextContent(text.ask_change[said]);
  });

  it("the same answer announces nothing", async () => {
    await mount();
    await wait();
    expect(api.post).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("order-news").textContent).toBe("");
  });

  // MEH-4467: «שיתוף פרטי האיסוף» carries what to pay, so it follows every
  // answer the page took, and only those.
  describe("what the shared pickup message says to pay", () => {
    const ready = { status: "ready", pickup_code: "4821", due_at_pickup_agorot: 5600 };
    const shared = async () => {
      const share = vi.fn(() => Promise.resolve());
      Object.defineProperty(navigator, "share", { configurable: true, value: share });
      fireEvent.click(screen.getByTestId("order-share-pickup"));
      await wait(0);
      delete navigator.share;
      return share.mock.calls[0][0].text;
    };

    it("the same answer again keeps the sum", async () => {
      answer(ready);
      await mount();
      await wait(EVERY * 4);
      expect(await shared()).toContain("56");
    });

    it("a payment logged meanwhile: the next check takes the sum off", async () => {
      answer(ready);
      await mount();
      answer({ ...ready, due_at_pickup_agorot: null });
      await wait();
      expect(await shared()).not.toContain("₪");
    });

    it("a cancel meanwhile: the next check takes the button off", async () => {
      answer(ready);
      await mount();
      answer({ ...ready, status: "cancelled" });
      await wait();
      expect(screen.queryByTestId("order-share-pickup")).toBeNull();
    });

    it("checks that fail for over a minute: no sum", async () => {
      answer(ready);
      await mount();
      vi.mocked(api.post).mockRejectedValue(new Error("offline"));
      await wait(EVERY * 3);
      expect(await shared()).not.toContain("₪");
    });

    it("an answer the page threw away does not make the old one fresh", async () => {
      answer(ready);
      await mount();
      let release = () => {};
      vi.mocked(api.post).mockImplementation(() => new Promise((resolve) => { release = () => resolve({ data: order({ ...ready, due_at_pickup_agorot: null }) }); }));
      await wait();
      const dialog = document.createElement("div");
      dialog.setAttribute("role", "dialog");
      dialog.setAttribute("aria-modal", "true");
      document.body.append(dialog);
      await wait(EVERY + 5_000);
      release();
      await wait(0);
      dialog.remove();
      expect(await shared()).not.toContain("₪");
    });
  });

  it("a hidden tab asks nothing; coming back asks at once", async () => {
    await mount();
    await seeTab(false);
    await wait(EVERY * 4);
    expect(api.post).toHaveBeenCalledTimes(1);
    answer({ status: "ready" });
    await seeTab(true);
    expect(status()).toBe("ready");
  });

  it.each(["handed", "declined", "cancelled", "expired", "no_show"])("%s: the order ended, nothing more is asked", async (ended) => {
    answer({ status: ended });
    await mount();
    await wait(EVERY * 3);
    await seeTab(true);
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it("nothing changes under an open dialog", async () => {
    await mount();
    fireEvent.click(screen.getByTestId("order-cancel"));
    answer({ status: "confirmed" });
    await wait();
    expect(status()).toBe("pending");
    expect(screen.getByTestId("order-cancel-confirm")).toBeTruthy();
  });

  it("a card that leaves the page usable (the install card, the chat) holds nothing up", async () => {
    await mount();
    const card = document.createElement("div");
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "false");
    document.body.append(card);
    answer({ status: "confirmed" });
    await wait();
    expect(status()).toBe("confirmed");
    card.remove();
  });

  it("an answer that started before the buyer's own action does not bring the old state back", async () => {
    answer({ status: "change_proposed", proposal: { slot_start: "2026-11-21T07:00:00Z", slot_end: "2026-11-21T08:00:00Z", total_agorot: 5000, note: null } });
    await mount();
    let release = () => {};
    const old = { data: order({ status: "change_proposed", note: "ישן" }) };
    vi.mocked(api.post).mockImplementation((path) =>
      path.endsWith("/accept-change") ? Promise.resolve({ data: order({ status: "confirmed" }) }) : new Promise((resolve) => { release = () => resolve(old); }));
    await wait();
    fireEvent.click(screen.getByTestId("order-accept"));
    await wait(0);
    expect(status()).toBe("confirmed");
    release();
    await wait(0);
    expect(status()).toBe("confirmed");
  });

  it("a failed read leaves the page as it is, and the next one works", async () => {
    await mount();
    vi.mocked(api.post).mockRejectedValue({ response: { status: 500 } });
    await wait();
    expect(status()).toBe("pending");
    expect(screen.queryByText(text.failed)).toBeNull();
    answer({ status: "confirmed" });
    await wait(); // one check is skipped after a failure
    expect(status()).toBe("pending");
    await wait();
    expect(status()).toBe("confirmed");
  });

  it("asks less and less while the server fails, and at once on return to the tab", async () => {
    await mount();
    vi.mocked(api.post).mockRejectedValue({ response: { status: 503 } });
    await wait(EVERY * 20); // checks 1, 3, 7 and 15
    expect(api.post).toHaveBeenCalledTimes(5);
    answer({ status: "ready" });
    await seeTab(true);
    expect(status()).toBe("ready");
  });

  it("an answer that is not an order stops the asking", async () => {
    await mount();
    vi.mocked(api.post).mockResolvedValue({ data: { nothing: true } });
    await wait(EVERY * 5);
    expect(api.post).toHaveBeenCalledTimes(2);
    expect(status()).toBe("pending");
  });

  it("the news goes quiet after the buyer's own cancel", async () => {
    await mount();
    answer({ status: "confirmed" });
    await wait();
    expect(screen.getByTestId("order-news").textContent).toBe(text.confirmed);
    answer({ status: "cancelled", can_cancel: false });
    fireEvent.click(screen.getByTestId("order-cancel"));
    fireEvent.click(screen.getByTestId("order-cancel-confirm"));
    await wait(0);
    expect(status()).toBe("cancelled");
    expect(screen.getByTestId("order-news").textContent).toBe("");
  });

  it("a link that died meanwhile stops the asking and keeps the page", async () => {
    await mount();
    vi.mocked(api.post).mockRejectedValue({ response: { status: 404 } });
    await wait(EVERY * 5);
    expect(api.post).toHaveBeenCalledTimes(2);
    expect(notFound).not.toHaveBeenCalled();
    expect(status()).toBe("pending");
  });

  it("one read at a time", async () => {
    await mount();
    vi.mocked(api.post).mockReturnValue(new Promise(() => {}));
    await wait(EVERY * 3);
    expect(api.post).toHaveBeenCalledTimes(2);
  });
});

describe("a business read that failed before", () => {
  it("is asked again without sending a page that is showing back to its loader", async () => {
    const cache = new Map();
    const first = await mount(cache);
    first.unmount();
    vi.mocked(api.get).mockReturnValue(new Promise(() => {}));
    const reads = vi.mocked(api.get).mock.calls.length;
    await mount(cache);
    expect(vi.mocked(api.get).mock.calls.length).toBeGreaterThan(reads);
    expect(screen.getByTestId("order-status")).toBeTruthy();
  });
});

describe("the flower of an order just sent", () => {
  it("opens once, over the step the order is on", async () => {
    markOrderSent(`/order/${ID}#t=${TOKEN}`);
    await mount();
    expect(playSaveBloom).toHaveBeenCalledExactlyOnceWith(expect.any(HTMLElement), { variant: "flower" });
    expect(screen.getByTestId("order-progress-sent").contains(vi.mocked(playSaveBloom).mock.calls[0][0])).toBe(true);
    answer({ status: "confirmed" });
    await wait();
    expect(playSaveBloom).toHaveBeenCalledTimes(1);
    expect(takeOrderSent(ID)).toBe(false);
  });

  it.each([["no order was sent", ""], ["another order was sent", `/order/${OTHER}#t=${TOKEN}`]])("stays closed: %s", async (_name, href) => {
    markOrderSent(href);
    await mount();
    expect(playSaveBloom).not.toHaveBeenCalled();
  });
});
