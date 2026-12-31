// MEH-3770: the warning after a vacation or a closed date overlaps orders the
// business already accepted.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/toast", () => ({ showToast: { info: vi.fn() } }));
vi.mock("@/lib/product-orders", async (importOriginal) => ({
  ...(await importOriginal()),
  loadAcceptedOrders: vi.fn(),
}));

import { loadAcceptedOrders } from "@/lib/product-orders";
import { showToast } from "@/lib/toast";
import { LISTED, ORDERS_HREF, onClosedDays, warnClosedDayOrders } from "@/lib/closed-day-orders";

const order = (id, slot, name = `לקוח ${id}`) => ({ id, slot_start: slot, customer_name: name });
const t = (key, values) => (key === "warning" ? `${values.count}|${values.list}` : key);

// The clock is pinned: "already passed" is time-derived (testing.md, MEH-2290).
beforeAll(() => vi.useFakeTimers({ now: new Date("2026-12-10T09:00:00Z") }));
afterAll(() => vi.useRealTimers());

describe("onClosedDays", () => {
  const orders = [
    order(1, "2026-12-10T10:30:00Z"),
    order(2, "2026-12-11T08:00:00Z"),
    order(3, "2026-12-20T08:00:00Z"),
  ];

  it("matches a single closed date by the Israel day, not the UTC day", () => {
    const late = [order(7, "2026-12-10T22:30:00Z")]; // UTC 10/12, Israel 11/12
    expect(onClosedDays(late, { dates: ["2026-12-11"] }).map((o) => o.id)).toEqual([7]);
    expect(onClosedDays(late, { dates: ["2026-12-10"] })).toEqual([]);
  });

  it("skips an order on the closed day whose time already passed", () => {
    const today = [order(8, "2026-12-10T06:00:00Z"), order(9, "2026-12-10T12:00:00Z")];
    expect(onClosedDays(today, { dates: ["2026-12-10"] }).map((o) => o.id)).toEqual([9]);
  });

  it("keeps today's parcel: its slot is the whole working day, not an hour that passed", () => {
    const parcel = { ...order(8, "2026-12-10T06:00:00Z"), slot_end: "2026-12-10T18:00:00Z", fulfilment: "shipping" };
    expect(onClosedDays([parcel], { dates: ["2026-12-10"] }).map((o) => o.id)).toEqual([8]);
  });

  it("takes both ends of a vacation as closed", () => {
    const hit = onClosedDays(orders, { from: "2026-12-10", until: "2026-12-11" });
    expect(hit.map((o) => o.id)).toEqual([1, 2]);
  });

  it("an open-ended vacation covers every later order", () => {
    const hit = onClosedDays(orders, { from: "2026-12-11", openEnded: true });
    expect(hit.map((o) => o.id)).toEqual([2, 3]);
  });

  it("a vacation with no end and not open-ended covers nothing", () => {
    expect(onClosedDays(orders, { from: "2026-12-10", until: null })).toEqual([]);
  });

  it("skips an order with no slot", () => {
    expect(onClosedDays([{ id: 9, customer_name: "x" }], { dates: ["2026-12-10"] })).toEqual([]);
  });
});

describe("warnClosedDayOrders", () => {
  beforeEach(() => vi.clearAllMocks());

  it("0 orders on the closed days: no toast", async () => {
    loadAcceptedOrders.mockResolvedValue([order(1, "2026-12-20T08:00:00Z")]);
    expect(await warnClosedDayOrders({ dates: ["2026-12-10"] }, { t, locale: "he" })).toBe(0);
    expect(showToast.info).not.toHaveBeenCalled();
  });

  it("1 order: names it and links to the orders tab", async () => {
    loadAcceptedOrders.mockResolvedValue([order(1, "2026-12-10T12:00:00Z", "דנה")]);
    expect(await warnClosedDayOrders({ dates: ["2026-12-10"] }, { t, locale: "he" })).toBe(1);
    const [text, opts] = showToast.info.mock.calls[0];
    expect(text.startsWith("1|דנה, ")).toBe(true);
    expect(opts.action).toEqual({ label: "action", href: ORDERS_HREF });
  });

  it("many orders: counts all, lists only the first few", async () => {
    const many = [1, 2, 3, 4, 5].map((i) => order(i, "2026-12-10T12:00:00Z"));
    loadAcceptedOrders.mockResolvedValue(many);
    expect(await warnClosedDayOrders({ dates: ["2026-12-10"] }, { t, locale: "he" })).toBe(5);
    const [text] = showToast.info.mock.calls[0];
    expect(text.split("|")[0]).toBe("5");
    expect(text.split("; ")).toHaveLength(LISTED);
    expect(text).not.toContain("לקוח 4");
  });

  it.each([401, 403, 404])("no orders to read here (%i): no toast and no throw", async (status) => {
    loadAcceptedOrders.mockRejectedValue({ response: { status } });
    expect(await warnClosedDayOrders({ dates: ["2026-12-10"] }, { t, locale: "he" })).toBe(0);
    expect(showToast.info).not.toHaveBeenCalled();
  });

  // MEH-4467: silence here used to read as "no orders on those days".
  it.each([
    ["the server failed", { response: { status: 503 } }],
    ["the network failed", new Error("Network Error")],
  ])("%s: says the orders were not checked, with a way to them", async (_name, err) => {
    loadAcceptedOrders.mockRejectedValue(err);
    expect(await warnClosedDayOrders({ dates: ["2026-12-10"] }, { t, locale: "he" })).toBe(0);
    const [text, opts] = showToast.info.mock.calls[0];
    expect(text).toContain("check_failed");
    expect(opts.action.href).toBe(ORDERS_HREF);
  });
});
