// The board's «נמסרה» moment: a line with a check per order handed over, and
// the flower only where the list ends with one. Cells: 0 / 1 / many orders
// left × handed / cancelled / not from this list.
import { useState } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const { apiMock, toast, bloom } = vi.hoisted(() => ({
  apiMock: { get: vi.fn(), post: vi.fn(), put: vi.fn() },
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  bloom: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("@/lib/toast", () => ({ showToast: toast }));
vi.mock("@/lib/save-bloom", () => ({ playSaveBloom: bloom }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ children }) => children }));

import Pressable from "@/components/ui/Pressable";
import OrdersBoard from "@/components/dashboard/orders/OrdersBoard";

const NOW = new Date("2026-12-28T08:00:00Z");
const HOLD = 1000;
const order = (id, name, extra = {}) => ({
  id,
  status: "ready",
  fulfilment: "pickup",
  slot_start: "2026-12-28T10:00:00Z",
  slot_end: "2026-12-28T12:00:00Z",
  items: [{ name: "חלה", qty: 1, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
  estimated_total_agorot: 2800,
  final_total_agorot: null,
  delivery_fee_agorot: 0,
  customer_name: name,
  customer_phone: "972501234567",
  created_at: "2026-12-27T10:00:00Z",
  paid_at: null,
  ...extra,
});
const bag = { kind: "bag", key: "bag-1", at: "2026-12-28T15:00:00Z", data: { id: "b-1", item_name: null, qty_total: 5, qty_left: 2, pickup_start: "2026-12-28T15:00:00Z" } };

function Page({ first, tools }) {
  const [orders, setOrders] = useState(first);
  return (
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrdersBoard orders={orders} tools={tools} onChanged={(next) => setOrders((old) => old.map((o) => (o.id === next.id ? next : o)))} />
    </NextIntlClientProvider>
  );
}
const open = (first, tools = { today: [], done: [] }) => render(<Page first={first} tools={tools} />);
const card = (name) => screen.getAllByTestId("order-card").find((el) => el.textContent.includes(name));
const tab = (key) => fireEvent.click(screen.getByTestId(`orders-tab-${key}`));

/** The dialog's own send button: the one that is not «חזרה» or the «×». */
const send = (dialog) => fireEvent.click(within(dialog).getAllByRole("button").find((el) => el.type === "submit"));

async function close(name, first, status = "handed") {
  const key = status === "handed" ? "handed" : "cancel";
  apiMock.post.mockResolvedValueOnce({ data: { ...first.find((o) => o.customer_name === name), status } });
  // PR 8232 folds «ביטול» under «עוד»; before it the button is on the card.
  const more = within(card(name)).queryByTestId("order-more-toggle");
  if (key === "cancel" && more) fireEvent.click(more);
  fireEvent.click(within(card(name)).getByTestId(`order-action-${key}`));
  const dialog = await vi.waitFor(() => screen.getByTestId(`order-${key}-dialog`));
  send(dialog);
  await pass(0);
}
const pass = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, shouldAdvanceTime: true });
  vi.clearAllMocks();
});
afterEach(() => vi.useRealTimers());

describe("an order handed over on the board", () => {
  it("one of many: a line with a check in its place, then it leaves; no flower and no toast", async () => {
    const first = [order("a", "דנה"), order("b", "יואב"), order("c", "רותם")];
    open(first);
    await close("יואב", first);
    const line = screen.getByTestId("order-handed-line");
    expect(line.textContent).toBe("יואבנמסרה");
    const [above, below] = screen.getAllByTestId("order-card");
    expect(above.compareDocumentPosition(line)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(below.compareDocumentPosition(line)).toBe(Node.DOCUMENT_POSITION_PRECEDING);
    expect(screen.getByTestId("orders-handed-status").textContent).toBe("יואב: נמסרה");
    expect(screen.getByTestId("orders-tab-confirmed").textContent).toContain("(2)");
    await pass(HOLD);
    expect(screen.queryByTestId("order-handed-line")).toBeNull();
    expect(screen.getAllByTestId("order-card")).toHaveLength(2);
    expect(screen.queryByTestId("orders-handed-end")).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
    expect(bloom).not.toHaveBeenCalled();
  });

  it("the last one: the line first, then the flower once and how many were handed over", async () => {
    const first = [order("a", "דנה"), order("b", "יואב")];
    open(first);
    tab("today");
    await close("דנה", first);
    await close("יואב", first);
    expect(screen.queryByTestId("orders-handed-end")).toBeNull();
    await pass(HOLD);
    expect(screen.getByTestId("orders-handed-end").textContent).toBe("שתי הזמנות נמסרו היום");
    expect(bloom).toHaveBeenCalledTimes(1);
    expect(bloom.mock.calls[0][1]).toEqual({ variant: "flower" });
    // Another tab and back: the flower is there, and does not open again.
    tab("done");
    tab("today");
    expect(screen.getByTestId("orders-handed-end")).toBeTruthy();
    expect(bloom).toHaveBeenCalledTimes(1);
  });

  it("the count takes in today's orders handed over before the page was opened", async () => {
    const first = [order("x", "נועה", { status: "handed" }), order("y", "איתן", { status: "handed" }), order("a", "דנה")];
    open(first);
    await close("דנה", first);
    await pass(HOLD);
    expect(screen.getByTestId("orders-handed-end").textContent).toBe("3 הזמנות נמסרו היום");
  });

  it("the last one cancelled, after another was handed over: no check, no flower", async () => {
    const first = [order("a", "דנה"), order("b", "יואב")];
    open(first);
    await close("דנה", first);
    await pass(HOLD);
    await close("יואב", first, "cancelled");
    await pass(HOLD);
    expect(screen.queryByTestId("order-handed-line")).toBeNull();
    expect(screen.queryByTestId("orders-handed-end")).toBeNull();
    expect(screen.getByTestId("orders-empty-list")).toBeTruthy();
    expect(bloom).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it("a surprise bag is still in «היום»: that list has not ended", async () => {
    const first = [order("a", "דנה")];
    open(first, { today: [bag], done: [] });
    tab("today");
    await close("דנה", first);
    await pass(HOLD);
    expect(screen.getByTestId("tool-card-bag")).toBeTruthy();
    expect(screen.queryByTestId("orders-handed-end")).toBeNull();
    expect(bloom).not.toHaveBeenCalled();
  });

  it("a finger on the screen holds the line until it lifts", async () => {
    const first = [order("a", "דנה"), order("b", "יואב")];
    open(first);
    await close("דנה", first);
    fireEvent.touchStart(document.body, { touches: [{ identifier: 1, target: document.body }] });
    await pass(HOLD * 2);
    expect(screen.getByTestId("order-handed-line")).toBeTruthy();
    fireEvent.touchEnd(document.body, { touches: [] });
    await pass(HOLD);
    expect(screen.queryByTestId("order-handed-line")).toBeNull();
  });

  it("closes only in the list it was pressed in", async () => {
    const first = [order("a", "דנה", { slot_start: "2026-12-29T10:00:00Z", slot_end: "2026-12-29T12:00:00Z" }), order("b", "יואב")];
    open(first);
    await close("דנה", first);
    expect(screen.getByTestId("order-handed-line")).toBeTruthy();
    tab("today");
    expect(screen.queryByTestId("order-handed-line")).toBeNull();
    expect(screen.getAllByTestId("order-card")).toHaveLength(1);
  });

  it("the last «עבר המועד» one: the filter stays until its line leaves, then the focus is on the tab", async () => {
    const first = [order("a", "דנה", { slot_start: "2026-12-27T05:00:00Z", slot_end: "2026-12-27T06:00:00Z" }), order("b", "יואב")];
    open(first);
    fireEvent.click(screen.getByTestId("orders-past-filter"));
    await close("דנה", first);
    expect(screen.getByTestId("orders-past-filter").textContent).toContain("1");
    expect(screen.getByTestId("orders-past-list")).toBeTruthy();
    await pass(HOLD);
    expect(screen.queryByTestId("orders-past-list")).toBeNull();
    expect(screen.getByTestId("orders-tab-confirmed")).toHaveFocus();
  });

  it("«לא שולמו» keeps the order, so the toast says it", async () => {
    const first = [order("a", "דנה", { owed: true }), order("b", "יואב")];
    open(first);
    fireEvent.click(screen.getByTestId("orders-owed-filter"));
    await close("דנה", first);
    expect(screen.queryByTestId("order-handed-line")).toBeNull();
    expect(toast.success).toHaveBeenCalledWith("דנה: נמסרה");
  });

  it("the end is said to a screen reader too", async () => {
    const first = [order("a", "דנה")];
    open(first);
    await close("דנה", first);
    await pass(HOLD);
    expect(screen.getByTestId("orders-handed-status").textContent).toBe("הזמנה אחת נמסרה היום");
  });

  it("two answers that come back together still end the list with the flower", async () => {
    const first = [order("a", "דנה"), order("b", "יואב")];
    open(first);
    const answers = [];
    for (const row of first) {
      apiMock.post.mockImplementationOnce(() => new Promise((resolve) => answers.push(() => resolve({ data: { ...row, status: "handed" } }))));
      fireEvent.click(within(card(row.customer_name)).getByTestId("order-action-handed"));
      const dialog = screen.getByTestId("order-handed-dialog");
      send(dialog);
      await pass(0);
      fireEvent.click(within(dialog).getByText(he.common.back));
      await pass(500);
    }
    answers.forEach((answer) => answer());
    await pass(0);
    await pass(HOLD);
    expect(answers).toHaveLength(2);
    expect(screen.getByTestId("orders-handed-end").textContent).toBe("שתי הזמנות נמסרו היום");
    expect(bloom).toHaveBeenCalledTimes(1);
  });

  it("one of two «עבר המועד»: the focus goes to the filter, not to a pressed button outside the board", async () => {
    const late = { slot_start: "2026-12-27T05:00:00Z", slot_end: "2026-12-27T06:00:00Z" };
    const first = [order("a", "דנה", late), order("b", "יואב", late)];
    render(<Pressable data-testid="orders-prep-day" aria-pressed="true">יום</Pressable>);
    open(first);
    fireEvent.click(screen.getByTestId("orders-past-filter"));
    await close("דנה", first);
    await pass(HOLD);
    expect(screen.getByTestId("orders-past-filter")).toHaveFocus();
  });
});
