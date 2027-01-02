// MEH-4296: «בחירת כמה הזמנות» on «מחכות לטיפול» and «מאושרות».
// Cells: movable orders 0 / 1 / many × selection mode closed / open, and
// ticked 0 / 1 / many inside it; the move, the result lines, the failure.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));

import api from "@/lib/api";
import OrdersBoard from "@/components/dashboard/orders/OrdersBoard";
import OrdersBulkSelect from "@/components/dashboard/orders/OrdersBulkSelect";
import OrdersWaiting from "@/components/dashboard/orders/OrdersWaiting";

const B = he.dashboard.producer.orders.bulk;
const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      {ui}
    </NextIntlClientProvider>,
  );

let seq = 0;
const order = (status, name) => {
  seq += 1;
  return {
    id: `0a000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
    status,
    fulfilment: "pickup",
    slot_start: "2027-03-10T07:00:00Z",
    slot_end: "2027-03-10T08:00:00Z",
    items: [{ name: "חלה", qty: 1, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
    estimated_total_agorot: 2800,
    final_total_agorot: null,
    delivery_fee_agorot: 0,
    customer_name: name,
    customer_phone: "972501234567",
    created_at: "2027-03-01T10:00:00Z",
    paid_at: null,
  };
};

const modeButton = () => screen.queryByTestId("orders-bulk-mode");
const openMode = () => fireEvent.click(modeButton());

beforeEach(() => {
  api.post.mockReset();
});

describe("«בחירת כמה הזמנות»", () => {
  it("a logged deposit: the row's «לתשלום» is what is left (MEH-4467)", () => {
    const owed = { ...order("confirmed", "דנה"), owed: true, estimated_total_agorot: 32000, paid_agorot: 10000, left_to_pay_agorot: 22000 };
    wrap(<OrdersBulkSelect list="confirmed" orders={[owed, order("confirmed", "רון")]} onChanged={() => {}}><p /></OrdersBulkSelect>);
    openMode();
    expect(screen.getAllByTestId("orders-bulk-row")[0].textContent).toMatch(/לתשלום: 220\s₪/);
  });

  it("open with one order it cannot take: the line says where it went", () => {
    wrap(<OrdersWaiting orders={[order("pending", "דנה"), order("pending", "רון"), { ...order("pending", "טל"), has_estimate: true }]} onChanged={() => {}} />);
    fireEvent.click(modeButton());
    expect(screen.getByTestId("orders-bulk-rest").textContent).toBe("הזמנה אחת לא מופיעה כאן, ומטפלים בה בכרטיס שלה.");
  });

  it("the count also holds what the tab counts and the rows never show", () => {
    wrap(<OrdersBulkSelect list="waiting" others={2} orders={[order("pending", "דנה"), order("pending", "רון")]} onChanged={() => {}}><p /></OrdersBulkSelect>);
    fireEvent.click(modeButton());
    expect(screen.getByTestId("orders-bulk-rest").textContent).toMatch(/^שתי הזמנות/);
  });

  it("a parcel's row says its day and no hour (MEH-4293)", () => {
    wrap(<OrdersWaiting orders={[{ ...order("pending", "דנה"), fulfilment: "shipping" }, order("pending", "רון")]} onChanged={() => {}} />);
    openMode();
    const [parcel, pickup] = screen.getAllByTestId("orders-bulk-row");
    expect(parcel.textContent).toContain("10.3");
    expect(parcel.textContent).not.toMatch(/\d\d:\d\d/);
    expect(pickup.textContent).toMatch(/09:00/);
  });

  it("0 movable orders (a price by weight, a custom request): no switch", () => {
    wrap(<OrdersWaiting orders={[{ ...order("pending", "דנה"), has_estimate: true }, { ...order("pending", "רון"), is_custom: true }]} onChanged={() => {}} />);
    expect(screen.getByTestId("orders-waiting")).toBeInTheDocument();
    expect(modeButton()).toBeNull();
  });

  it("1 movable order: no switch, the card stays", () => {
    wrap(<OrdersWaiting orders={[order("pending", "דנה")]} onChanged={() => {}} />);
    expect(modeButton()).toBeNull();
    expect(screen.getByText("דנה")).toBeTruthy();
  });

  it("many, closed: the switch and the full cards; open: rows, a bar with nothing ticked, the move off", () => {
    wrap(<OrdersWaiting orders={[order("pending", "דנה"), order("pending", "רון"), order("change_proposed", "גיל")]} onChanged={() => {}} />);
    expect(modeButton().textContent).toBe(B.select_many);
    expect(screen.queryByTestId("orders-bulk-bar")).toBeNull();
    openMode();
    // Only the two the move is open to get a row; the proposal is not offered.
    expect(screen.getAllByTestId("orders-bulk-row")).toHaveLength(2);
    expect(screen.queryByText("גיל")).toBeNull();
    expect(screen.getByTestId("orders-bulk-count").textContent).toBe("סמנו הזמנות כדי לעדכן אותן יחד");
    expect(screen.getByTestId("orders-bulk-confirm").disabled).toBe(true);
  });

  it("one ticked, then all: the count follows and «לאשר» sends every ticked id once", async () => {
    const [a, b, c] = [order("pending", "דנה"), order("pending", "רון"), order("pending", "נוי")];
    api.post.mockResolvedValue({ data: { orders: [a, b].map((o) => ({ ...o, status: "confirmed" })), skipped: 1 } });
    const onChanged = vi.fn();
    wrap(<OrdersWaiting orders={[a, b, c]} onChanged={onChanged} />);
    openMode();
    fireEvent.click(screen.getByTestId(`orders-bulk-select-${a.id}`));
    expect(screen.getByTestId("orders-bulk-count").textContent).toBe("נבחרה הזמנה אחת");
    fireEvent.click(screen.getByTestId("orders-bulk-select-all"));
    expect(screen.getByTestId("orders-bulk-count").textContent).toBe("נבחרו 3 הזמנות");
    fireEvent.click(screen.getByTestId("orders-bulk-confirm"));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2));
    const [url, body] = api.post.mock.calls[0];
    expect(url).toBe("/producers/me/product-orders/bulk");
    expect(body.action).toBe("confirm");
    expect([...body.order_ids].sort()).toEqual([a.id, b.id, c.id].sort());
    expect(screen.getByTestId("orders-bulk-moved").textContent).toBe("שתי הזמנות אושרו");
    expect(screen.getByTestId("orders-bulk-skipped").textContent).toContain("הזמנה אחת לא עודכנה");
    // The one that did not move is still ticked; the two that moved are not.
    expect(screen.getByTestId(`orders-bulk-select-${c.id}`).checked).toBe(true);
    expect(screen.getByTestId("orders-bulk-count").textContent).toBe("נבחרה הזמנה אחת");
  });

  it("«מאושרות»: «מוכנה לאיסוף» for the accepted ones; an order already ready is not offered", async () => {
    const [a, b] = [order("confirmed", "דנה"), order("confirmed", "רון")];
    api.post.mockResolvedValue({ data: { orders: [a, b].map((o) => ({ ...o, status: "ready" })), skipped: 0 } });
    wrap(<OrdersBoard orders={[a, b, order("ready", "גיל")]} onChanged={() => {}} />);
    fireEvent.click(screen.getByTestId("orders-tab-confirmed"));
    openMode();
    expect(screen.getAllByTestId("orders-bulk-row")).toHaveLength(2);
    fireEvent.click(screen.getByTestId("orders-bulk-select-all"));
    fireEvent.click(screen.getByTestId("orders-bulk-ready"));
    expect((await screen.findByTestId("orders-bulk-moved")).textContent).toBe("שתי הזמנות מוכנות לאיסוף");
    expect(api.post.mock.calls[0][1].action).toBe("ready");
    expect(screen.queryByTestId("orders-bulk-skipped")).toBeNull();
  });

  it("an estimate, a custom request, a day order with no hour and a delivery are not offered", () => {
    const estimate = { ...order("pending", "מחיר משוער"), has_estimate: true };
    const custom = { ...order("pending", "בקשה אישית"), is_custom: true };
    const day = { ...order("pending", "בתיאום"), time_coordinated: true };
    const delivery = { ...order("confirmed", "משלוח"), fulfilment: "delivery" };
    const { unmount } = wrap(<OrdersWaiting orders={[order("pending", "דנה"), order("pending", "רון"), estimate, custom, day]} onChanged={() => {}} />);
    openMode();
    expect(screen.getAllByTestId("orders-bulk-row").map((r) => r.textContent).join()).not.toMatch(/מחיר משוער|בקשה אישית|בתיאום/);
    expect(screen.getAllByTestId("orders-bulk-row")).toHaveLength(2);
    unmount();
    wrap(<OrdersBoard orders={[order("confirmed", "נוי"), order("confirmed", "גיל"), delivery]} onChanged={() => {}} />);
    openMode();
    expect(screen.getAllByTestId("orders-bulk-row")).toHaveLength(2);
    expect(screen.queryByText("משלוח")).toBeNull();
  });

  it("a failed call shows the error and keeps the ticks", async () => {
    const [a, b] = [order("pending", "דנה"), order("pending", "רון")];
    api.post.mockRejectedValue(new Error("network"));
    wrap(<OrdersWaiting orders={[a, b]} onChanged={() => {}} />);
    openMode();
    fireEvent.click(screen.getByTestId("orders-bulk-select-all"));
    fireEvent.click(screen.getByTestId("orders-bulk-confirm"));
    expect(await screen.findByText(he.dashboard.producer.orders.actions.failed)).toBeTruthy();
    expect(screen.getByTestId("orders-bulk-count").textContent).toBe("נבחרו שתי הזמנות");
  });

  it("«סיום» brings the full cards back, and another tab starts closed", () => {
    wrap(<OrdersBoard orders={[order("change_proposed", "דנה"), order("confirmed", "נוי"), order("confirmed", "גיל")]} onChanged={() => {}} />);
    openMode();
    expect(screen.getByTestId("orders-bulk-bar")).toBeTruthy();
    fireEvent.click(modeButton());
    expect(screen.queryByTestId("orders-bulk-bar")).toBeNull();
    openMode();
    fireEvent.click(screen.getByTestId("orders-tab-proposed"));
    fireEvent.click(screen.getByTestId("orders-tab-confirmed"));
    expect(screen.queryByTestId("orders-bulk-bar")).toBeNull();
    expect(modeButton().textContent).toBe(B.select_many);
  });
});
