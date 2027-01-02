/**
 * Module:   OrderStatusOneAnswer.test
 * Purpose:  The home page, «ההזמנות שלי» and the order's own page say the same
 *           about every order status, also about one this page does not know
 *           yet (MEH-4821): still running, never «בוטלה».
 * Does NOT: check the business's side (OrderButtonsMatchServer.test.js) or that
 *           a new status is placed on the server (tests/test_meh4821_status_groups.py).
 */
import { describe, expect, it } from "vitest";
import { isOpenOrder, statusView } from "@/lib/buyer-order";
import { activeOrders } from "@/lib/home-orders";
import { mergeMyOrders } from "@/lib/my-orders-merge";
import { ORDER_OPEN_STATUSES, ORDER_STATUSES } from "@/lib/server-lists";
import he from "@/messages/he.json";

const order = (/** @type {string} */ status) => ({
  id: "o1", status, fulfilment: "pickup", producer_name: "משק", items: [],
  slot_start: "2027-01-03T08:00:00Z", created_at: "2027-01-01T08:00:00Z",
});
const running = (/** @type {string} */ status) => ({
  "the order page": isOpenOrder(status),
  "the home page": activeOrders([order(status)]).length === 1,
  "my orders": mergeMyOrders({ orders: [order(status)], groupBuys: [], bags: [] }).active.length === 1,
});
const same = (/** @type {boolean} */ value) => ({ "the order page": value, "the home page": value, "my orders": value });

describe("one answer for every order status", () => {
  it.each([...ORDER_STATUSES])("%s: running or over, and a name", (status) => {
    expect(running(status)).toEqual(same(ORDER_OPEN_STATUSES.includes(status)));
    expect(he.my_orders.status).toHaveProperty(status);
  });

  it("every status has a headline of its own", () => {
    const headlines = ORDER_STATUSES.map((status) => statusView(order(status)).headline);
    expect(new Set(headlines).size).toBe(ORDER_STATUSES.length);
  });

  it("a change the buyer left unanswered is not «לא נענתה», which blames the business", () => {
    const lapsed = { ...order("expired"), lapsed_proposal: true };
    const row = mergeMyOrders({ orders: [lapsed], groupBuys: [], bags: [] }).past[0];
    expect(row.status).toBe("cancelled");
    expect(statusView(lapsed).headline).toBe("expired_proposal");
  });

  it("a status added after this tab was opened is still running, not cancelled", () => {
    expect(running("on_the_way")).toEqual(same(true));
    expect(statusView(order("on_the_way")).headline).toBe("title");
  });
});
