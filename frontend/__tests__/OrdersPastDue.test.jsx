/**
 * MEH-4774 — «עבר המועד» above the order lists: orders taken on whose
 * hand-over window is over and that nobody closed. Cells: 0 (hidden) · 1 ·
 * many × off · on; the last one closed ends the filter; it and «לא שולמו»
 * are never on together. Real he.json, a frozen clock.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));

import OrdersBoard from "@/components/dashboard/orders/OrdersBoard";
import { pastDueOrders } from "@/lib/product-orders";

const T = he.dashboard.producer.orders.past_due;
// The two button names are bold inside the sentence, so the match is on the whole paragraph.
const HINT = (_own, el) => el.tagName === "P" && el.textContent.includes("סמנו נמסרה ללקוח או הלקוח לא הגיע");
const NOW = new Date("2026-12-22T10:00:00Z");
const PAST = { slot_start: "2026-12-22T07:00:00Z", slot_end: "2026-12-22T10:00:00Z" };
const LATER = { slot_start: "2026-12-22T09:00:00Z", slot_end: "2026-12-22T10:01:00Z" };

let seq = 0;
const order = (over = {}) => {
  seq += 1;
  return {
    id: `0b000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
    producer_id: "7e57a6f0-0000-4000-8000-000000000007",
    status: "confirmed",
    fulfilment: "pickup",
    ...PAST,
    items: [{ name: "חלה", qty: 2, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
    estimated_total_agorot: 5600,
    final_total_agorot: null,
    delivery_fee_agorot: 0,
    customer_name: "דנה לוי",
    customer_phone: "972501234567",
    created_at: "2026-12-20T10:00:00Z",
    has_estimate: false,
    paid_at: null,
    ...over,
  };
};

const board = (orders) => (
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
    <OrdersBoard orders={orders} onChanged={vi.fn()} />
  </NextIntlClientProvider>
);
const filter = () => screen.queryByTestId("orders-tab-past");

beforeEach(() => vi.useFakeTimers({ now: NOW, toFake: ["Date"] }));
afterEach(() => vi.useRealTimers());

describe("pastDueOrders", () => {
  it("only an order taken on whose window has ended", () => {
    const statuses = ["pending", "change_proposed", "confirmed", "ready", "handed", "no_show", "cancelled"];
    const found = pastDueOrders(statuses.map((status) => order({ status })), NOW);
    expect(found.map((o) => o.status)).toEqual(["confirmed", "ready"]);
    expect(pastDueOrders([order(LATER)], NOW)).toEqual([]);
    expect(pastDueOrders(undefined, NOW)).toEqual([]);
    expect(pastDueOrders([order({ fulfilment: "shipping" })], NOW)).toEqual([]);
    expect(pastDueOrders([order({ fulfilment: "delivery" })], NOW)).toHaveLength(1);
  });

  it("a day order goes by its agreed hour", () => {
    const agreed = { handover_start: "2026-12-22T13:00:00Z", handover_end: "2026-12-22T14:00:00Z" };
    expect(pastDueOrders([order({ time_coordinated: true, ...agreed })], NOW)).toEqual([]);
  });
});

describe("the «עבר המועד» filter", () => {
  it("is hidden when no window has passed", () => {
    render(board([order(LATER), order({ status: "handed" })]));
    expect(filter()).toBeNull();
  });

  it("one: counts it, on shows it with what to do, another chip brings its list back", () => {
    render(board([order({ customer_name: "רות כהן" }), order(LATER)]));
    expect(filter().textContent).toBe(T.filter.replace("{count}", "1"));
    expect(filter().getAttribute("aria-selected")).toBe("false");
    expect(screen.queryByText(HINT)).toBeNull();
    fireEvent.click(filter());
    const list = screen.getByTestId("orders-past-list");
    expect(within(list).getAllByTestId("order-card")).toHaveLength(1);
    expect(within(list).getByText("רות כהן")).toBeTruthy();
    expect(within(list).getByText(HINT).textContent).toContain("ההזמנה הזאת");
    expect(filter().getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByTestId("orders-tab-confirmed"));
    expect(screen.queryByTestId("orders-past-list")).toBeNull();
    expect(filter().getAttribute("aria-selected")).toBe("false");
  });

  it("many, and «לא שולמו» replaces it instead of adding to it", () => {
    render(board([order(), order({ status: "ready" }), order({ ...LATER, owed: true })]));
    fireEvent.click(filter());
    expect(within(screen.getByTestId("orders-past-list")).getAllByTestId("order-card")).toHaveLength(2);
    fireEvent.click(screen.getByTestId("orders-tab-owed"));
    expect(filter().getAttribute("aria-selected")).toBe("false");
    expect(screen.queryByTestId("orders-past-list")).toBeNull();
    const owed = within(screen.getByTestId("orders-owed-list"));
    expect(owed.getAllByTestId("order-card")).toHaveLength(1);
    expect(owed.queryByText(HINT)).toBeNull();
  });

  it("the last one closed ends the filter", () => {
    const last = order();
    const { rerender } = render(board([last]));
    fireEvent.click(filter());
    rerender(board([{ ...last, status: "handed" }]));
    expect(filter()).toBeNull();
    expect(screen.getByTestId("orders-tab-confirmed").getAttribute("aria-selected")).toBe("true");
    // The next window that passes shows the button, not the filtered list.
    rerender(board([{ ...last, status: "handed" }, order()]));
    expect(filter().getAttribute("aria-selected")).toBe("false");
    expect(screen.getByRole("tablist")).toBeTruthy();
  });
});
