// MEH-4697 — which of the buyer's orders the home page shows: the running ones
// in the «הזמנה פעילה» bar, and one finished order per business in the
// «להזמין שוב» shelf. 0 / 1 / many for both lists.
import { describe, it, expect } from "vitest";
import { activeOrders, orderAgainList, ORDER_AGAIN_MAX } from "@/lib/home-orders";

const line = (name, product_id = "p1") => ({ product_id, variant_id: null, name, qty: 1 });
const order = (over = {}) => ({
  id: "o1",
  producer_id: "b1",
  producer_name: "מאפיית רוח השדה",
  status: "handed",
  slot_start: "2026-12-18T10:00:00Z",
  slot_end: "2026-12-18T11:00:00Z",
  created_at: "2026-12-10T08:00:00Z",
  items: [line("לחם כוסמין")],
  ...over,
});

describe("activeOrders", () => {
  it("0: no orders, or only finished ones → []", () => {
    expect(activeOrders([])).toEqual([]);
    expect(activeOrders([order({ status: "handed" }), order({ status: "declined" })])).toEqual([]);
  });

  it("1: a confirmed order is running", () => {
    const o = order({ status: "confirmed" });
    expect(activeOrders([o, order({ id: "o2" })])).toEqual([o]);
  });

  it("many: every running status, soonest hand-over first", () => {
    const late = order({ id: "late", status: "pending", slot_start: "2026-12-20T10:00:00Z" });
    const soon = order({ id: "soon", status: "ready", slot_start: "2026-12-17T10:00:00Z" });
    const proposed = order({ id: "prop", status: "change_proposed", slot_start: "2026-12-18T10:00:00Z" });
    expect(activeOrders([late, soon, proposed]).map((o) => o.id)).toEqual(["soon", "prop", "late"]);
  });
});

describe("orderAgainList", () => {
  it("0: no finished order with a product that still exists → []", () => {
    expect(orderAgainList([])).toEqual([]);
    expect(orderAgainList([order({ status: "confirmed" })])).toEqual([]);
    // Every product of the order was deleted: nothing to put back in the cart.
    expect(orderAgainList([order({ items: [line("ישן", null)] })])).toEqual([]);
    // A custom request has no lines.
    expect(orderAgainList([order({ is_custom: true, items: [] })])).toEqual([]);
  });

  it("1: one finished order → one card", () => {
    expect(orderAgainList([order()]).map((o) => o.id)).toEqual(["o1"]);
  });

  it("many: newest order per business, one card per business", () => {
    const newer = order({ id: "new", created_at: "2026-12-14T08:00:00Z" });
    const older = order({ id: "old", created_at: "2026-12-01T08:00:00Z" });
    const other = order({ id: "eggs", producer_id: "b2", created_at: "2026-12-12T08:00:00Z" });
    expect(orderAgainList([older, other, newer]).map((o) => o.id)).toEqual(["new", "eggs"]);
  });

  it("a cancelled or declined order can be ordered again too", () => {
    const list = orderAgainList([
      order({ id: "c", status: "cancelled" }),
      order({ id: "d", producer_id: "b2", status: "declined" }),
    ]);
    expect(list.map((o) => o.id)).toEqual(["c", "d"]);
  });

  it("caps the shelf", () => {
    const many = Array.from({ length: ORDER_AGAIN_MAX + 3 }, (_, i) =>
      order({ id: `o${i}`, producer_id: `b${i}`, created_at: `2026-12-${String(i + 1).padStart(2, "0")}T08:00:00Z` }),
    );
    expect(orderAgainList(many)).toHaveLength(ORDER_AGAIN_MAX);
  });
});
