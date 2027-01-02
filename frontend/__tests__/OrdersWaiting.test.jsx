/**
 * «מחכות לטיפול» as its own section at the top of the orders tab (Sapir 23/12,
 * mockup A). The matrix (CLAUDE.md 5-state rule): 0 / 1 / many orders × the
 * rows closed / one opened, 5 and 6 orders for «כל ההזמנות שמחכות», and what
 * the section says after an answer. Real he.json.
 */
import { useState } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

import api from "@/lib/api";
import OrdersBoard from "@/components/dashboard/orders/OrdersBoard";
import OrdersWaiting from "@/components/dashboard/orders/OrdersWaiting";

const NAMES = ["דנה", "רון", "נוי", "גיל", "יעל", "עומר", "תמר"];

/** Order `n`: the higher the number, the later its deadline. */
const order = (n, over = {}) => ({
  id: `0a000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  status: "pending",
  fulfilment: "pickup",
  slot_start: "2027-03-10T07:00:00Z",
  slot_end: "2027-03-10T08:00:00Z",
  items: [{ name: "חלה", qty: 2, unit_price_agorot: 2000, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
  estimated_total_agorot: 4000,
  final_total_agorot: null,
  delivery_fee_agorot: 0,
  customer_name: NAMES[n - 1],
  customer_phone: "972501234567",
  created_at: "2027-03-01T10:00:00Z",
  expires_at: `2027-03-0${n + 1}T10:00:00Z`,
  paid_at: null,
  ...over,
});
const many = (count) => Array.from({ length: count }, (_, i) => order(i + 1));

const wrap = (ui) => (
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
    {ui}
  </NextIntlClientProvider>
);
const draw = (orders) => render(wrap(<OrdersWaiting orders={orders} onChanged={() => {}} />));

/** The page's own part: a changed order replaces the old one. */
function Page({ start }) {
  const [orders, setOrders] = useState(start);
  return <OrdersWaiting orders={orders} onChanged={(next) => setOrders((old) => old.map((o) => (o.id === next.id ? next : o)))} />;
}

const section = () => screen.queryByTestId("orders-waiting");
const rows = () => screen.queryAllByTestId("orders-waiting-row");
const card = () => screen.getByTestId("order-card");
const said = () => screen.getByTestId("orders-waiting-done").textContent;

beforeEach(() => api.post.mockReset());

describe("how many wait × what is open", () => {
  it("0: no section and nothing said, the rest of the tab stays", () => {
    render(wrap(<OrdersWaiting orders={[order(1, { status: "confirmed" })]} onChanged={() => {}}><p>השאר</p></OrdersWaiting>));
    expect(section()).toBeNull();
    expect(said()).toBe("");
    expect(screen.getByText("השאר")).toBeInTheDocument();
  });

  it("1: the whole card, open, with no row, no «חדשה» and no bulk switch", () => {
    draw([order(1)]);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("מחכות לטיפול (1)");
    expect(within(card()).getByTestId("order-action-confirm")).toHaveTextContent("לאשר");
    expect(within(card()).queryByTestId("order-status")).toBeNull();
    expect(rows()).toHaveLength(0);
    expect(screen.queryByTestId("orders-bulk-mode")).toBeNull();
    expect(screen.queryByTestId("orders-waiting-all")).toBeNull();
  });

  it("many, closed: the nearest deadline is the open card, whatever order they arrive in; no deadline is last", () => {
    draw([order(3), order(4, { expires_at: null }), order(1), order(2)]);
    expect(card()).toHaveTextContent("דנה");
    expect(rows().map((r) => r.textContent)).toEqual([
      expect.stringContaining("רון"),
      expect.stringContaining("נוי"),
      expect.stringContaining("גיל"),
    ]);
    expect(rows()[0]).toHaveTextContent("לתשלום: 40 ₪");
    expect(rows()[0]).toHaveTextContent("2 × \u2068חלה\u2069");
    expect(rows()[0]).toHaveTextContent("לענות עד יום רביעי 3.3, 12:00");
    expect(rows()[2]).not.toHaveTextContent("לענות עד");
  });

  it("many, another row opened: its card takes the focus and the first one closes", () => {
    draw(many(3));
    fireEvent.click(rows()[1]);
    expect(card()).toHaveTextContent("נוי");
    expect(card()).toHaveFocus();
    expect(rows()).toHaveLength(2);
    expect(rows()[0]).toHaveTextContent("דנה");
    expect(rows()[1]).toHaveTextContent("רון");
  });

  it("5 show with no button; 6 hide one behind «כל ההזמנות שמחכות», which opens and closes", () => {
    const { unmount } = draw(many(5));
    expect(rows()).toHaveLength(4);
    expect(screen.queryByTestId("orders-waiting-all")).toBeNull();
    unmount();
    draw(many(6));
    const all = screen.getByTestId("orders-waiting-all");
    expect(rows()).toHaveLength(4);
    expect(all).toHaveTextContent("כל ההזמנות שמחכות (6)");
    fireEvent.click(all);
    expect(rows()).toHaveLength(5);
    // The sixth is open when she folds the list: it stays.
    fireEvent.click(rows()[4]);
    fireEvent.click(all);
    expect(card()).toHaveTextContent("עומר");
  });

  it("an order waiting for the customer's answer is not here", () => {
    draw([order(1, { status: "change_proposed" })]);
    expect(section()).toBeNull();
  });
});

describe("rows of other kinds of business", () => {
  it("a custom request says its guests and that it waits for a price, never «0 ₪»", () => {
    draw([order(1), order(2, { is_custom: true, unpriced: true, items: [], guests: 12, estimated_total_agorot: 0 })]);
    expect(rows()[0]).toHaveTextContent("בקשה אישית ל-12 מוזמנים");
    expect(rows()[0]).toHaveTextContent("מחכה למחיר שלכם");
    expect(rows()[0]).not.toHaveTextContent("₪");
  });

  it("a product sold by weight reads as a weight, not a count", () => {
    const tomatoes = { name: "עגבניות", qty: 3, unit_price_agorot: 800, price_unit: "100g", price_is_estimate: true, contains_alcohol: false };
    draw([order(1), order(2, { items: [tomatoes], has_estimate: true })]);
    expect(rows()[0]).toHaveTextContent("300 גרם");
    expect(rows()[0]).not.toHaveTextContent("×");
  });
});

describe("while she works", () => {
  it("a new order with a nearer deadline is drawn above and does not take the open card", () => {
    const { rerender } = render(wrap(<OrdersWaiting orders={[order(2)]} onChanged={() => {}} />));
    const before = card();
    rerender(wrap(<OrdersWaiting orders={[order(2), order(1)]} onChanged={() => {}} />));
    expect(card()).toBe(before);
    expect(card()).toHaveTextContent("רון");
    expect(rows()[0]).toHaveTextContent("דנה");
  });

  it("approving opens the next one, and the last approval says how many were approved", async () => {
    render(wrap(<Page start={many(2)} />));
    api.post
      .mockResolvedValueOnce({ data: order(1, { status: "confirmed" }) })
      .mockResolvedValueOnce({ data: order(2, { status: "confirmed" }) });
    fireEvent.click(screen.getByTestId("order-action-confirm"));
    await waitFor(() => expect(card()).toHaveTextContent("רון"));
    // The button she pressed is gone; the keyboard goes on from the next card.
    // The focus moves in an effect, after the card is drawn, so it is waited for.
    await waitFor(() => expect(card()).toHaveFocus());
    expect(said()).toBe("");
    fireEvent.click(screen.getByTestId("order-action-confirm"));
    await waitFor(() => expect(section()).toBeNull());
    expect(said()).toBe("שתי הזמנות אושרו");
  });

  it("approving all of them together says it too, though the bar is gone", async () => {
    render(wrap(<Page start={many(3)} />));
    api.post.mockResolvedValue({ data: { orders: many(3).map((o) => ({ ...o, status: "confirmed" })), skipped: 0 } });
    fireEvent.click(screen.getByTestId("orders-bulk-mode"));
    expect(screen.getAllByTestId("orders-bulk-row")).toHaveLength(3);
    fireEvent.click(screen.getByTestId("orders-bulk-select-all"));
    fireEvent.click(screen.getByTestId("orders-bulk-confirm"));
    await waitFor(() => expect(section()).toBeNull());
    expect(said()).toBe("3 הזמנות אושרו");
  });

  it("an answer given elsewhere on the page counts, and leaves the focus where it is", () => {
    const at = (a, b) => wrap(<OrdersWaiting orders={[order(1, { status: a }), order(2, { status: b })]} onChanged={() => {}}><input aria-label="חיפוש" /></OrdersWaiting>);
    const { rerender } = render(at("pending", "pending"));
    screen.getByLabelText("חיפוש").focus();
    rerender(at("confirmed", "pending"));
    expect(card()).toHaveTextContent("רון");
    expect(screen.getByLabelText("חיפוש")).toHaveFocus();
    rerender(at("confirmed", "confirmed"));
    expect(said()).toBe("שתי הזמנות אושרו");
    // Filled up again, one approved and the last one declined: nothing is said.
    rerender(at("pending", "pending"));
    rerender(at("confirmed", "pending"));
    rerender(at("confirmed", "declined"));
    expect(said()).toBe("");
  });

  it("a last order that was declined is not called approved", async () => {
    render(wrap(<Page start={[order(1)]} />));
    api.post.mockResolvedValue({ data: order(1, { status: "declined" }) });
    fireEvent.click(screen.getByTestId("order-action-decline"));
    fireEvent.click(within(screen.getByTestId("order-decline-dialog")).getByRole("button", { name: "לדחות" }));
    await waitFor(() => expect(section()).toBeNull());
    expect(said()).toBe("");
  });
});

describe("the board under it", () => {
  const board = (orders) => render(wrap(<OrdersBoard orders={orders} onChanged={() => {}} />));
  const tab = (key) => screen.queryByTestId(`orders-tab-${key}`);

  it("has no «מחכות לטיפול» tab, and «מחכות לתשובת הלקוח» only while an offer is out", () => {
    const { unmount } = board([order(1), order(2, { status: "confirmed" })]);
    expect(tab("waiting")).toBeNull();
    expect(tab("proposed")).toBeNull();
    expect(screen.queryAllByTestId("order-card")).toHaveLength(1);
    unmount();
    board([order(1, { status: "change_proposed" }), order(2, { status: "confirmed" })]);
    expect(tab("proposed")).toHaveTextContent("מחכות לתשובת הלקוח (1)");
    // The first tab is first for the keyboard too.
    fireEvent.keyDown(tab("confirmed"), { key: "Home" });
    expect(tab("proposed")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("order-card")).toHaveTextContent("דנה");
  });

  it("the customer answers the last offer while its tab is open: «מאושרות» opens", () => {
    const { rerender } = board([order(1, { status: "change_proposed" })]);
    expect(tab("proposed")).toHaveAttribute("aria-selected", "true");
    rerender(wrap(<OrdersBoard orders={[order(1, { status: "confirmed" })]} onChanged={() => {}} />));
    expect(tab("proposed")).toBeNull();
    expect(tab("confirmed")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("order-card")).toHaveTextContent("דנה");
    // Another offer goes out while she reads «מאושרות»: the list stays put.
    rerender(wrap(<OrdersBoard orders={[order(1, { status: "confirmed" }), order(2, { status: "change_proposed" })]} onChanged={() => {}} />));
    expect(tab("proposed")).toHaveAttribute("aria-selected", "false");
    expect(tab("confirmed")).toHaveAttribute("aria-selected", "true");
  });
});
