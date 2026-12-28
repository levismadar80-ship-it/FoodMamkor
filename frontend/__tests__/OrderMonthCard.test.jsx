/**
 * MEH-3962 — «סיכום החודש» on the owner's orders tab, and the accountant's CSV.
 *
 * States: an empty month (one line; the files are OrderFiles.test.jsx) / a
 * month with orders and payments (the facts) / some orders without a cost (the note) /
 * no cost at all (no cost or «נשאר» line) / «החודש הקודם» reads the month
 * before and «החודש הבא» appears only then. Rendered with the real he.json.
 *
 * MEH-4572: «מה נמכר הכי הרבה»: 0 rows → no list, 1 row, many rows in the
 * server's order with an option named next to its product.
 *
 * Also: another month's numbers never sit under a month's name while it
 * loads, and a failed read shows the error with a retry (review findings).
 *
 * Discrimination: drop the without_cost note → that case goes red; show the
 * cost line when cost is null → the «no cost» case goes red; build the month
 * by string slicing that wraps wrong in January → the shiftMonth case goes red.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
vi.mock("@/lib/use-israel-today", () => ({ default: () => "2026-12-09" }));
import api from "@/lib/api";
import OrderMonthCard from "@/components/dashboard/orders/OrderMonthCard";
import { paymentsCsv, shiftMonth } from "@/lib/order-month";
import { ORDERS_CHANGED_EVENT } from "@/lib/product-orders";

const month = (over = {}) => ({
  month: "2026-12",
  orders: 0,
  total_agorot: 0,
  received_agorot: 0,
  cost_agorot: null,
  left_agorot: null,
  without_cost: 0,
  payments: [],
  top_products: [],
  ...over,
});

const payment = {
  paid_on: "2026-12-04",
  customer_name: "שירן",
  order_day: "2026-12-05",
  method: "bit",
  amount_agorot: 15000,
};

function renderCard(props = {}) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderMonthCard {...props} />
    </NextIntlClientProvider>,
  );
}

describe("OrderMonthCard", () => {
  beforeEach(() => api.get.mockReset());

  it("an empty month says so, and its year can still be downloaded", async () => {
    api.get.mockResolvedValue({ data: month() });
    renderCard();
    expect(await screen.findByTestId("orders-month-empty")).toHaveTextContent("אין הזמנות מוצרים בחודש הזה.");
    expect(api.get).toHaveBeenCalledWith("/producers/me/product-orders/month", { params: { month: "2026-12" } });
    expect(screen.getByRole("option", { name: "כל שנת 2026" })).toBeInTheDocument();
  });

  it("only group buys or bags: the orders file alone, with no «no orders» and no payments file", async () => {
    api.get.mockResolvedValue({ data: month({ has_reservations: true }) });
    renderCard({ filesOnly: true });
    expect(await screen.findByTestId("orders-files-orders")).toBeInTheDocument();
    expect(screen.getAllByText("הורדת קבצים")).toHaveLength(1);
    expect(screen.queryByTestId("orders-files-payments")).toBeNull();
    // One period choice, not a stepper and a choice.
    expect(screen.queryByTestId("orders-month-label")).toBeNull();
    expect(screen.queryByTestId("orders-month-empty")).toBeNull();
  });

  it("nothing was ever ordered in any way: no card", async () => {
    api.get.mockResolvedValue({ data: month({ has_reservations: false }) });
    const { container } = renderCard({ filesOnly: true });
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    await act(async () => {});
    expect(container).toBeEmptyDOMElement();
  });

  it("a month with orders shows its numbers and the file", async () => {
    api.get.mockResolvedValue({
      data: month({
        orders: 12,
        total_agorot: 184000,
        received_agorot: 150000,
        cost_agorot: 72000,
        left_agorot: 112000,
        payments: [payment],
      }),
    });
    renderCard();
    expect(await screen.findByTestId("orders-month-orders")).toHaveTextContent("הזמנות: 12");
    expect(screen.getByTestId("orders-month-total")).toHaveTextContent("סכום ההזמנות: 1,840 ₪");
    expect(screen.getByTestId("orders-month-received")).toHaveTextContent("התקבל בפועל: 1,500 ₪");
    expect(screen.getByTestId("orders-month-cost")).toHaveTextContent("העלות שלכם: 720 ₪");
    expect(screen.getByTestId("orders-month-left")).toHaveTextContent("הרווח אחרי עלות המוצרים: 1,120 ₪");
    expect(screen.getByTestId("orders-files")).toBeInTheDocument();
    expect(screen.queryByTestId("orders-month-without-cost")).toBeNull();
  });

  it("orders without a cost are named, with the way to add one", async () => {
    api.get.mockResolvedValue({
      data: month({ orders: 5, total_agorot: 50000, cost_agorot: 10000, left_agorot: 20000, without_cost: 3 }),
    });
    renderCard();
    expect(await screen.findByTestId("orders-month-without-cost")).toHaveTextContent(
      "3 הזמנות לא נכללו בחישוב, כי למוצרים שלהן לא רשומה עלות. אפשר להוסיף עלות בעריכת המוצר.",
    );
  });

  it("with no cost at all there is no cost or «נשאר» line", async () => {
    api.get.mockResolvedValue({ data: month({ orders: 2, total_agorot: 8000, without_cost: 2 }) });
    renderCard();
    await screen.findByTestId("orders-month-orders");
    expect(screen.queryByTestId("orders-month-cost")).toBeNull();
    expect(screen.queryByTestId("orders-month-left")).toBeNull();
    expect(screen.getByTestId("orders-month-without-cost")).toHaveTextContent("שתי הזמנות לא נכללו בחישוב");
  });

  it("«החודש הקודם» reads November, and only then «החודש הבא» can be pressed", async () => {
    api.get.mockResolvedValue({ data: month() });
    renderCard();
    await screen.findByTestId("orders-month-empty");
    expect(screen.getByTestId("orders-month-label-next")).toBeDisabled();
    fireEvent.click(screen.getByTestId("orders-month-label-prev"));
    await waitFor(() =>
      expect(api.get).toHaveBeenLastCalledWith("/producers/me/product-orders/month", { params: { month: "2026-11" } }),
    );
    expect(screen.getByTestId("orders-month-label-next")).toBeEnabled();
    // The files follow the month on screen.
    expect(screen.getByTestId("orders-files-period")).toHaveValue("2026-11");
  });
});

describe("OrderMonthCard: never another month's numbers", () => {
  beforeEach(() => api.get.mockReset());

  it("while November loads, December's numbers are gone", async () => {
    api.get.mockResolvedValueOnce({ data: month({ orders: 4, total_agorot: 40000 }) });
    api.get.mockReturnValueOnce(new Promise(() => {})); // November never answers
    renderCard();
    await screen.findByTestId("orders-month-orders");
    fireEvent.click(screen.getByTestId("orders-month-label-prev"));
    expect(await screen.findByTestId("orders-month-loading")).toBeInTheDocument();
    expect(screen.queryByTestId("orders-month-orders")).toBeNull();
    expect(screen.getByTestId("orders-month-label")).toHaveTextContent("נובמבר");
  });

  it("a failed read says so, and «נסו שוב» reads again", async () => {
    api.get.mockRejectedValueOnce(new Error("429"));
    api.get.mockResolvedValueOnce({ data: month() });
    renderCard();
    expect(await screen.findByTestId("orders-month-error")).toHaveTextContent("לא הצלחנו לטעון את ההזמנות. נסו שוב.");
    fireEvent.click(screen.getByRole("button", { name: "נסו שוב" }));
    expect(await screen.findByTestId("orders-month-empty")).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledTimes(2);
  });
});

describe("order-month helpers", () => {
  it("a payment saved on the board reaches the month and its file without a reload", async () => {
    // Spec 74 (persona day): a deposit logged on a card, then «הורדת קובץ
    // התשלומים», gave a file without that deposit (the card read once).
    api.get.mockReset();
    api.get.mockResolvedValueOnce({ data: month() });
    renderCard();
    expect(await screen.findByTestId("orders-month-empty")).toBeInTheDocument();
    api.get.mockResolvedValueOnce({ data: month({ orders: 1, total_agorot: 5000, received_agorot: 1000, payments: [payment] }) });
    window.dispatchEvent(new Event(ORDERS_CHANGED_EVENT));
    expect(await screen.findByTestId("orders-month-received")).toHaveTextContent("10");
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it("shiftMonth crosses the year both ways", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(shiftMonth("2026-12", -12)).toBe("2025-12");
  });

  it("the accountant's file: BOM, headers, one row per payment, a formula start neutralised", () => {
    const csv = paymentsCsv([payment, { ...payment, customer_name: "=HYPERLINK()" }], {
      headers: ["תאריך תשלום", "לקוח", "תאריך ההזמנה", "אמצעי תשלום", "סכום (₪)"],
      date: (iso) => iso.split("-").reverse().join("."),
      method: (key) => ({ bit: "ביט" })[key],
    });
    expect(csv.startsWith("﻿")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines[0]).toBe('"תאריך תשלום","לקוח","תאריך ההזמנה","אמצעי תשלום","סכום (₪)"');
    expect(lines[1]).toBe('"04.12.2026","שירן","05.12.2026","ביט","150"');
    expect(lines[2]).toContain(`"'=HYPERLINK()"`);
  });
});

describe("OrderMonthCard: מה נמכר הכי הרבה (MEH-4572)", () => {
  beforeEach(() => api.get.mockReset());

  it("a backend a deploy behind (no top_products) still shows the month", async () => {
    const { top_products: _drop, ...old } = month({ orders: 1, total_agorot: 5000 });
    api.get.mockResolvedValue({ data: old });
    renderCard();
    expect(await screen.findByTestId("orders-month-orders")).toBeInTheDocument();
    expect(screen.queryByTestId("orders-month-error")).toBeNull();
  });

  it("no product lines → no list", async () => {
    api.get.mockResolvedValue({ data: month({ orders: 1, total_agorot: 5000 }) });
    renderCard();
    await screen.findByTestId("orders-month-orders");
    expect(screen.queryByTestId("orders-month-top")).toBeNull();
  });

  it("one product is one row, with its quantity and sum", async () => {
    api.get.mockResolvedValue({
      data: month({ orders: 1, total_agorot: 5000, top_products: [{ name: "חלה", variant_name: null, qty: 2, total_agorot: 5000 }] }),
    });
    renderCard();
    const top = await screen.findByTestId("orders-month-top");
    expect(top).toHaveTextContent("מה נמכר הכי הרבה");
    const rows = top.querySelectorAll("li");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("חלה");
    expect(rows[0]).toHaveTextContent("כמות 2 · 50 ₪");
  });

  it("many rows keep the server's order, and an option is named next to its product", async () => {
    api.get.mockResolvedValue({
      data: month({
        orders: 2,
        total_agorot: 31000,
        top_products: [
          { name: "עוגת גבינה", variant_name: null, qty: 1, total_agorot: 12000 },
          { name: "חלה", variant_name: null, qty: 4, total_agorot: 10000 },
          { name: "עוגת גבינה", variant_name: "קטנה", qty: 1, total_agorot: 9000 },
        ],
      }),
    });
    renderCard();
    const rows = (await screen.findByTestId("orders-month-top")).querySelectorAll("li");
    expect([...rows].map((r) => r.firstChild.textContent)).toEqual(["עוגת גבינה", "חלה", "עוגת גבינה (קטנה)"]);
  });
});

describe("OrderMonthCard: orders the business cancelled (MEH-3180)", () => {
  beforeEach(() => api.get.mockReset());

  it.each([
    ["switched off", {}],
    ["none cancelled", { accepted_orders: 20, cancelled_by_business: 0 }],
    ["none accepted", { accepted_orders: 0, cancelled_by_business: 0 }],
  ])("%s: no line", async (_name, numbers) => {
    api.get.mockResolvedValue({ data: month({ orders: 3, ...numbers }) });
    renderCard();
    await screen.findByTestId("orders-month-orders");
    expect(screen.queryByTestId("orders-month-cancelled")).toBeNull();
  });

  it("says how many of how many", async () => {
    api.get.mockResolvedValue({ data: month({ orders: 18, accepted_orders: 20, cancelled_by_business: 2 }) });
    renderCard();
    expect(await screen.findByTestId("orders-month-cancelled")).toHaveTextContent(
      "הזמנות שביטלתם אחרי האישור: 2 מתוך 20",
    );
  });

  it("a month whose every order was cancelled says so, not «no orders»", async () => {
    api.get.mockResolvedValue({ data: month({ accepted_orders: 1, cancelled_by_business: 1 }) });
    renderCard();
    expect(await screen.findByTestId("orders-month-cancelled")).toHaveTextContent("1 מתוך 1");
    expect(screen.getByTestId("orders-month-orders")).toHaveTextContent("הזמנות: 0");
    expect(screen.queryByTestId("orders-month-empty")).toBeNull();
  });
});
