/**
 * MEH-4575 — how a buyer reached a business page goes into her order, and
 * the owner's «סיכום החודש» shows the month's site orders by way in.
 *
 * lib/order-channel.js: ?src= / ?utm_source= (the printed QR already says
 * utm_source=qr) win; the referrer counts only when the visit began on this
 * page; an unknown value is nothing. orderBody carries `channel` only when
 * known. The card: 0 known-way orders → no list / one way → one row (and
 * «אחר» for the rest) / many → a row each, a way with 0 left out.
 *
 * Discrimination: read only `src` → the printed-QR case goes red; take the
 * referrer on any page → the «visit began elsewhere» case goes red; show the
 * list when only «אחר» has orders → the first card case goes red.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
vi.mock("@/lib/use-israel-today", () => ({ default: () => "2026-12-09" }));
import api from "@/lib/api";
import OrderMonthCard from "@/components/dashboard/orders/OrderMonthCard";
import { channelFromReferrer, channelFromSearch, orderChannel, rememberChannel } from "@/lib/order-channel";
import { orderBody } from "@/lib/order-sheet";
import { buildBusinessQrUrl } from "@/lib/qr";

function landOn(path, search = "", referrer = "", firstPath = path) {
  window.history.replaceState(null, "", `${path}${search}`);
  Object.defineProperty(document, "referrer", { value: referrer, configurable: true });
  vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ name: `https://mehamakor.co.il${firstPath}` }]);
}

describe("order-channel", () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it("reads src and utm_source, with the long names too, and nothing else", () => {
    expect(channelFromSearch("?src=wa")).toBe("wa");
    expect(channelFromSearch("?src=Instagram")).toBe("ig");
    expect(channelFromSearch("?utm_source=facebook")).toBe("fb");
    expect(channelFromSearch("?src=tiktok")).toBeNull();
    expect(channelFromSearch("")).toBeNull();
  });

  it("the printed QR's own link counts as qr", () => {
    const url = new URL(buildBusinessQrUrl({ id: "p1" }));
    expect(channelFromSearch(url.search)).toBe("qr");
  });

  it("knows Instagram and Facebook referrers, and no other", () => {
    expect(channelFromReferrer("https://l.instagram.com/?u=x")).toBe("ig");
    expect(channelFromReferrer("https://m.facebook.com/")).toBe("fb");
    expect(channelFromReferrer("https://www.google.com/")).toBeNull();
    expect(channelFromReferrer("")).toBeNull();
  });

  it("a link with ?src= is remembered for that business only", () => {
    landOn("/dana-bakery", "?src=wa");
    rememberChannel("p1");
    expect(orderChannel("p1")).toBe("wa");
    expect(orderChannel("p2")).toBeNull();
  });

  it("the referrer counts when the visit began on this page", () => {
    landOn("/dana-bakery", "", "https://l.instagram.com/");
    rememberChannel("p1");
    expect(orderChannel("p1")).toBe("ig");
  });

  it("the referrer does not count when the visit began elsewhere", () => {
    landOn("/dana-bakery", "", "https://l.instagram.com/", "/");
    rememberChannel("p1");
    expect(orderChannel("p1")).toBeNull();
  });

  it("orderBody carries channel only when known", () => {
    const base = { producerId: "p1", picks: {}, fulfilment: "pickup", slotStart: "s", name: "דנה", phone: "0501234567", code: "", city: "", address: "", note: "", ageDeclared: false, key: "k" };
    expect(orderBody({ ...base, channel: "wa" }).channel).toBe("wa");
    expect("channel" in orderBody({ ...base, channel: null })).toBe(false);
  });
});

const month = (over = {}) => ({
  month: "2026-12",
  orders: 3,
  total_agorot: 9000,
  received_agorot: 0,
  cost_agorot: null,
  left_agorot: null,
  without_cost: 0,
  payments: [],
  top_products: [],
  channels: { qr: 0, wa: 0, ig: 0, fb: 0, other: 3 },
  ...over,
});

function renderCard() {
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderMonthCard />
    </NextIntlClientProvider>,
  );
}

describe("OrderMonthCard: מאיפה הגיעו ההזמנות מהאתר", () => {
  beforeEach(() => api.get.mockReset());

  it("only «אחר» → no list (it would say nothing)", async () => {
    api.get.mockResolvedValue({ data: month() });
    renderCard();
    await screen.findByTestId("orders-month-orders");
    expect(screen.queryByTestId("orders-month-channels")).toBeNull();
  });

  it("one known way → its row, and «אחר» for the rest", async () => {
    api.get.mockResolvedValue({ data: month({ channels: { qr: 2, wa: 0, ig: 0, fb: 0, other: 1 } }) });
    renderCard();
    const list = await screen.findByTestId("orders-month-channels");
    expect([...list.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["QR בעסק: 2", "אחר: 1"]);
  });

  it("many ways → a row each, a way with no orders left out, no «אחר» at 0", async () => {
    api.get.mockResolvedValue({ data: month({ channels: { qr: 1, wa: 5, ig: 0, fb: 2, other: 0 } }) });
    renderCard();
    const list = await screen.findByTestId("orders-month-channels");
    expect([...list.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["QR בעסק: 1", "וואטסאפ: 5", "פייסבוק: 2"]);
  });
});
