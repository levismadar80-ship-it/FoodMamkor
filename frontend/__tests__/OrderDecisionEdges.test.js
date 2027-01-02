/** MEH-4821: what the dashboard can conclude from a partial or stale response. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import api from "@/lib/api";
import {
  PAGE_LIMIT, agorotFromInput, dayLabel, dayTile, estimateKind, groupOrders, hhmm, isSetUp,
  loadOrdersBetween, loadPendingPage, loadSettings, loadWindows, pastDueOrders, pendingCount,
  shekelsPlain, shekelsText, soldOutChoices, withAnswers,
} from "@/lib/product-orders";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
beforeEach(() => vi.resetAllMocks());

describe("order display and amounts", () => {
  it("unrecognized statuses never enter a bucket", () => {
    const empty = { waiting: [], proposed: [], confirmed: [], today: [], done: [] };
    expect(groupOrders([{ status: "future_state" }])).toEqual(empty);
    expect(groupOrders(null)).toEqual(empty);
    expect(pastDueOrders(null)).toEqual([]);
  });
  it("missing choices and estimates stay empty", () => {
    expect(soldOutChoices({})).toEqual({ dishes: [], addOns: [] });
    expect(soldOutChoices({ items: [{ product_id: "dish", name: "Bread" }] })).toEqual({
      dishes: [{ id: "dish", name: "Bread" }], addOns: [],
    });
    expect(estimateKind(null)).toBeNull();
  });
  it("unreadable dates never reach the formatter", () => {
    expect(hhmm("invalid")).toBe("");
    expect(dayLabel("invalid")).toBe("");
    expect(dayTile("invalid")).toEqual({ weekday: "", date: "", rel: null });
  });
  it("defaults to the Israel day, even before UTC midnight", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-09T22:01:00Z"));
      expect(dayTile("2026-12-10T08:00:00Z").rel).toBe("today");
    } finally {
      vi.useRealTimers();
    }
  });
  it.each([NaN, Infinity, -Infinity, "100", null])("does not display %s as an amount", (amount) => {
    expect(shekelsPlain(amount)).toBe("");
    expect(shekelsText(amount)).toBe("");
  });
  it("allows the exact maximum with grouping and either decimal mark", () => {
    expect(agorotFromInput("1,250.50 ₪", 1250.5)).toBe(125050);
    expect(agorotFromInput("12,50", 12.5)).toBe(1250);
    expect(agorotFromInput("12.51", 12.5)).toBeNaN();
    expect(agorotFromInput("0.00", 0)).toBe(0);
  });
  it.each(["-1", "0.001", "0.0000001", "0,0000001", "1.00000000000000001", "900719925474099", "9".repeat(400)])(
    "rejects an amount that cannot be represented in agorot (case %#)", (text) => {
      expect(agorotFromInput(text)).toBeNaN();
    },
  );
  it("a missing configuration is not ready, even with windows", () => {
    expect(isSetUp(null, [])).toBe(false);
    expect(isSetUp(null, [{}])).toBe(false);
    expect(isSetUp({ enabled: true, business_id_number: "123", time_mode: "day" }, [])).toBe(true);
  });
  it("only an answer can replace a pending row, and it cannot undo a later outcome", () => {
    const waiting = { id: "one", status: "pending", note: "current" };
    const stale = { ...waiting, note: "older" };
    const done = { id: "two", status: "collected" };
    const confirmed = { id: "two", status: "confirmed" };
    expect(withAnswers([waiting, done], [stale, confirmed])).toEqual([waiting, done]);
    expect(withAnswers([waiting], [{ ...waiting, status: "confirmed" }])[0].status).toBe("confirmed");
  });
});

describe("order reads", () => {
  it("only a missing settings resource means no setup", async () => {
    api.get.mockRejectedValueOnce({ response: { status: 404 } });
    expect(await loadSettings()).toBeNull();
    for (const error of [new Error("offline"), { response: { status: 503 } }, null]) {
      api.get.mockRejectedValueOnce(error);
      await expect(loadSettings()).rejects.toBe(error);
    }
  });
  it("keeps pickup points and zones, defaulting only omitted lists", async () => {
    const point = { id: "145490bb-f3e1-46c0-a9fc-4f0602ac03b3", city: "עכו" };
    api.get.mockResolvedValueOnce({ data: { windows: [], pickup_points: [point], delivery_zones: ["צפון"] } });
    expect(await loadWindows()).toMatchObject({ pickupPoints: [point], deliveryZones: ["צפון"] });
    api.get.mockResolvedValueOnce({ data: { windows: [] } });
    expect(await loadWindows()).toMatchObject({ pickupPoints: [], deliveryZones: [] });
  });
  it("the badge requests one row but reads the total, while the page requests a page", async () => {
    const page = { orders: [], total: 8 };
    api.get.mockResolvedValue({ data: page });
    expect(await pendingCount()).toBe(page.total);
    expect(await loadPendingPage()).toEqual(page);
    // The page lists what waits for her answer, a request to move an order too.
    expect(api.get.mock.calls).toEqual([{ status: "pending", limit: 1 }, { to_answer: true, limit: PAGE_LIMIT }].map((params) => [
      "/producers/me/product-orders", { params },
    ]));
  });
  it("stops on an empty page even if the reported total is stale", async () => {
    const from = "2026-12-01";
    const to = "2026-12-31";
    api.get.mockResolvedValue({ data: { orders: [], total: 7 } });
    expect(await loadOrdersBetween(from, to)).toEqual([]);
    expect(api.get.mock.calls).toEqual([[
      "/producers/me/product-orders", { params: { from, to, limit: PAGE_LIMIT, offset: 0 } },
    ]]);
  });
});
