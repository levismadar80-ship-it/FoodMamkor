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

const inPage = (ui) => (
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
    {ui}
  </NextIntlClientProvider>
);
const wrap = (ui) => render(inPage(ui));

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

/** Five orders: under that everything is on the screen and there is no field (MEH-4821). */
const five = (over = {}) => [order(over), order(), order(), order(), order()];

const field = () => screen.getByTestId("orders-search");
const type = (text) => fireEvent.change(field(), { target: { value: text } });
/** The typing pause passes and the answer is drawn. */
const settle = () => act(() => vi.advanceTimersByTimeAsync(300));
const answer = (orders, total = orders.length) => api.get.mockResolvedValue({ data: { orders, total } });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("order search", () => {
  it("is labelled, and one character keeps the tabs and asks nothing", async () => {
    wrap(<OrdersBoard orders={five()} onChanged={vi.fn()} />);
    expect(screen.getByLabelText(T.label)).toBe(field());
    // The live regions are there before any search, and silent: the search's
    // own, and the board's for an order handed over (HandedMoment.jsx).
    expect(screen.getAllByRole("status").map((el) => el.textContent)).toEqual(["", ""]);
    type("ד");
    expect(screen.getByTestId("orders-tab-confirmed")).toBeTruthy();
    expect(screen.queryByTestId("orders-search-results")).toBeNull();
    await settle();
    expect(api.get).not.toHaveBeenCalled();
  });

  it("0 results: the empty note, no tabs", async () => {
    answer([]);
    wrap(<OrdersBoard orders={five()} onChanged={vi.fn()} />);
    type("רותם");
    expect(screen.getByTestId("orders-search-loading").textContent).toBe(T.loading);
    await settle();
    expect(screen.getByTestId("orders-search-empty").textContent).toBe(T.empty);
    expect(screen.queryByTestId("orders-tab-confirmed")).toBeNull();
    expect(api.get).toHaveBeenCalledWith("/producers/me/product-orders", { params: { q: "רותם", limit: 50 } });
  });

  it("a result answered above the board since the search shows its new state", async () => {
    const [waiting, ...rest] = five({ customer_name: "רותם כהן", status: "pending" });
    answer([waiting]);
    const { rerender } = wrap(<OrdersBoard orders={[waiting, ...rest]} onChanged={vi.fn()} />);
    type("רותם");
    await settle();
    expect(screen.getByTestId("order-action-confirm")).toBeInTheDocument();
    rerender(inPage(<OrdersBoard orders={[{ ...waiting, status: "confirmed" }, ...rest]} onChanged={vi.fn()} />));
    expect(screen.queryByTestId("order-action-confirm")).toBeNull();
    expect(screen.getByText("רותם כהן")).toBeInTheDocument();
  });

  it("1 result, then many, then clearing brings the tabs back", async () => {
    answer([order({ customer_name: "רותם כהן", status: "handed" })]);
    wrap(<OrdersBoard orders={five()} onChanged={vi.fn()} />);
    type("רותם");
    await settle();
    screen.getByText("רותם כהן");
    expect(screen.getByTestId("orders-search-status").textContent).toBe("נמצאה הזמנה אחת");

    answer([order({ customer_name: "רותם א" }), order({ customer_name: "רותם ב" }), order({ customer_name: "רותם ג" })]);
    type("רות");
    await settle();
    screen.getByText("רותם ג");
    expect(screen.getByTestId("orders-search-results").querySelectorAll(":scope > ul > li")).toHaveLength(3);
    expect(screen.getByTestId("orders-search-status").textContent).toBe("נמצאו 3 הזמנות");

    type("");
    expect(screen.getByTestId("orders-tab-confirmed")).toBeTruthy();
    expect(screen.queryByTestId("orders-search-results")).toBeNull();
  });

  it("more matches than one page: says how many are shown", async () => {
    answer([order({ customer_name: "רותם א" }), order({ customer_name: "רותם ב" })], 80);
    wrap(<OrdersBoard orders={five()} onChanged={vi.fn()} />);
    type("רותם");
    await settle();
    const more = "מוצגות 2 מתוך 80. אפשר להקליד עוד כדי לצמצם.";
    expect(screen.getByTestId("orders-search-more").textContent).toBe(more);
    expect(screen.getByTestId("orders-search-status").textContent).toBe(`נמצאו שתי הזמנות. ${more}`);
  });

  it("a slow answer to an older query never shows over the newer one", async () => {
    let first;
    api.get
      .mockImplementationOnce(() => new Promise((resolve) => { first = resolve; }))
      .mockResolvedValueOnce({ data: { orders: [order({ customer_name: "רותם חדש" })], total: 1 } });
    wrap(<OrdersBoard orders={five()} onChanged={vi.fn()} />);
    type("רות");
    await settle();
    type("רותם");
    await settle();
    await act(async () => first({ data: { orders: [order({ customer_name: "רות ישן" })], total: 1 } }));
    screen.getByText("רותם חדש");
    expect(screen.queryByText("רות ישן")).toBeNull();
  });

  it("a search typed again after clearing reads afresh", async () => {
    answer([order({ customer_name: "רותם כהן" })]);
    wrap(<OrdersBoard orders={five()} onChanged={vi.fn()} />);
    type("רותם");
    await settle();
    type("");
    type("רותם");
    expect(screen.getByTestId("orders-search-loading")).toBeTruthy();
    await settle();
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it("the board shrinks under five while she searches: the field stays until she clears it", async () => {
    answer([order({ customer_name: "רותם כהן" })]);
    const rows = five();
    const { rerender } = wrap(<OrdersBoard orders={rows} onChanged={vi.fn()} />);
    type("רותם");
    await settle();
    rerender(inPage(<OrdersBoard orders={rows.slice(0, 4)} onChanged={vi.fn()} />));
    expect(field()).toHaveValue("רותם");
    type("");
    expect(screen.queryByTestId("orders-search")).toBeNull();
  });

  it("a failed read says so", async () => {
    api.get.mockRejectedValue(new Error("network"));
    wrap(<OrdersBoard orders={five()} onChanged={vi.fn()} />);
    type("0541234567");
    await settle();
    expect(screen.getByTestId("orders-search-failed")).toHaveTextContent(T.failed);
    // «נסו שוב» sends the same words again.
    const searches = () => vi.mocked(api.get).mock.calls.filter(([, config]) => config?.params?.q).length;
    const before = searches();
    fireEvent.click(screen.getByTestId("orders-search-failed-retry"));
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(searches()).toBe(before + 1);
  });

  it.each([0, 1, 4])("%i orders: no search field", (n) => {
    wrap(<OrdersBoard orders={Array.from({ length: n }, () => order())} onChanged={vi.fn()} />);
    expect(screen.queryByTestId("orders-search")).toBeNull();
    expect(api.get).not.toHaveBeenCalled();
  });
});
