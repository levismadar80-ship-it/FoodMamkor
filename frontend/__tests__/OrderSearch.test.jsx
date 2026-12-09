/**
 * MEH-4518 — the order search above the owner's board.
 *
 * Cells: the field × (empty or 1 character: the usual tabs) × (2+ characters:
 * results replace the tabs) × (0 · 1 · many results · a failed read), the
 * request (q, limit), and clearing the field bringing the tabs back. Real
 * he.json. The 300 ms typing pause runs on fake timers (testing.md MEH-4431:
 * no real delay inside a findBy).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));

import api from "@/lib/api";
import OrdersBoard from "@/components/dashboard/orders/OrdersBoard";

const T = he.dashboard.producer.orders.search;

const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      {ui}
    </NextIntlClientProvider>,
  );

let seq = 0;
function order(over = {}) {
  seq += 1;
  return {
    id: `0b000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
    producer_id: "7e57a6f0-0000-4000-8000-000000000007",
    status: "confirmed",
    fulfilment: "pickup",
    slot_start: "2026-11-30T07:00:00Z",
    slot_end: "2026-11-30T08:00:00Z",
    items: [{ name: "חלה", qty: 2, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
    estimated_total_agorot: 5600,
    final_total_agorot: null,
    delivery_fee_agorot: 0,
    delivery_city: null,
    customer_name: "דנה לוי",
    customer_phone: "972501234567",
    delivery_address: null,
    note: null,
    proposal: null,
    created_at: "2026-11-27T10:00:00Z",
    expires_at: null,
    age_declared: false,
    has_estimate: false,
    repeat: null,
    paid_at: null,
    ...over,
  };
}

const field = () => screen.getByTestId("orders-search");
const type = (text) => fireEvent.change(field(), { target: { value: text } });
/** The typing pause passes and the answer is drawn. */
const settle = () => act(() => vi.advanceTimersByTimeAsync(300));
const answer = (orders) => api.get.mockResolvedValue({ data: { orders, total: orders.length } });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("order search", () => {
  it("is labelled, and one character keeps the tabs and asks nothing", async () => {
    wrap(<OrdersBoard orders={[order()]} onChanged={vi.fn()} />);
    expect(screen.getByLabelText(T.label)).toBe(field());
    type("ד");
    expect(screen.getByTestId("orders-tab-waiting")).toBeTruthy();
    expect(screen.queryByTestId("orders-search-results")).toBeNull();
    await settle();
    expect(api.get).not.toHaveBeenCalled();
  });

  it("0 results: the empty note, no tabs", async () => {
    answer([]);
    wrap(<OrdersBoard orders={[order()]} onChanged={vi.fn()} />);
    type("רותם");
    expect(screen.getByTestId("orders-search-loading").textContent).toBe(T.loading);
    await settle();
    expect(screen.getByTestId("orders-search-empty").textContent).toBe(T.empty);
    expect(screen.queryByTestId("orders-tab-waiting")).toBeNull();
    expect(api.get).toHaveBeenCalledWith("/producers/me/product-orders", { params: { q: "רותם", limit: 50 } });
  });

  it("1 result, then many, then clearing brings the tabs back", async () => {
    answer([order({ customer_name: "רותם כהן", status: "handed" })]);
    wrap(<OrdersBoard orders={[order()]} onChanged={vi.fn()} />);
    type("רותם");
    await settle();
    screen.getByText("רותם כהן");
    expect(screen.getByRole("status").textContent).toBe("נמצאה הזמנה אחת");

    answer([order({ customer_name: "רותם א" }), order({ customer_name: "רותם ב" }), order({ customer_name: "רותם ג" })]);
    type("רות");
    await settle();
    screen.getByText("רותם ג");
    expect(screen.getByTestId("orders-search-results").querySelectorAll(":scope > ul > li")).toHaveLength(3);
    expect(screen.getByRole("status").textContent).toBe("נמצאו 3 הזמנות");

    type("");
    expect(screen.getByTestId("orders-tab-waiting")).toBeTruthy();
    expect(screen.queryByTestId("orders-search-results")).toBeNull();
  });

  it("a failed read says so", async () => {
    api.get.mockRejectedValue(new Error("network"));
    wrap(<OrdersBoard orders={[order()]} onChanged={vi.fn()} />);
    type("0541234567");
    await settle();
    expect(screen.getByTestId("orders-search-failed").textContent).toBe(T.failed);
  });

  it("no orders at all: the empty board, no search field", () => {
    wrap(<OrdersBoard orders={[]} onChanged={vi.fn()} />);
    expect(screen.queryByTestId("orders-search")).toBeNull();
    expect(api.get).not.toHaveBeenCalled();
  });
});
