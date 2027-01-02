/**
 * MEH-3962 — the payment log on the business's order card (deposit, then the
 * balance), after Cake it.
 *
 * Cells: 0 payments (only «הוספת תשלום») · 1 (progress, balance by the pickup
 * day) · many (each row) × form closed / open; a past pickup day (no «עד»);
 * marked paid (no add button); save posts agorot and closes; a zero amount is
 * refused on screen; delete; a server error shows; marked paid by hand with
 * a balance (no balance line); 1 and many × form open; pickup today keeps
 * «עד»; a comma amount; the card hides the log on a pending order and keeps
 * it on a cancelled one; a lost answer (one key for the same payment, another
 * for a changed one). Real he.json.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/use-israel-today", () => ({ default: () => "2026-12-09", useNow: () => new Date("2026-12-09T10:00:00Z") }));

import api from "@/lib/api";
import OrderPayments from "@/components/dashboard/orders/OrderPayments";
import OrderPaidControl from "@/components/dashboard/orders/OrderPaidControl";
import { confirmAsked } from "./helpers/ask-first";

const T = he.dashboard.producer.orders.payments;
const ID = "0a000000-0000-4000-8000-000000000001";

const intl = (ui) => (
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
    {ui}
  </NextIntlClientProvider>
);
const wrap = (ui) => render(intl(ui));

const pay = (n, amount, method = "bit", day = "2026-12-08") => ({
  id: `0b000000-0000-4000-8000-00000000000${n}`,
  amount_agorot: amount,
  method,
  paid_on: day,
});

function order(over = {}) {
  return {
    id: ID,
    status: "confirmed",
    slot_start: "2026-12-11T07:00:00Z",
    estimated_total_agorot: 30000,
    final_total_agorot: null,
    delivery_fee_agorot: 2000,
    paid_at: null,
    payments: [],
    paid_agorot: 0,
    ...over,
  };
}

/** A full server answer for the generated zod parse. */
const answer = (over) => ({
  id: ID, producer_id: "7e57a6f0-0000-4000-8000-000000000007", status: "confirmed", fulfilment: "pickup",
  slot_start: "2026-12-11T07:00:00Z", slot_end: "2026-12-11T08:00:00Z", items: [], estimated_total_agorot: 30000,
  final_total_agorot: null, delivery_fee_agorot: 2000, delivery_city: null, customer_name: "דנה", customer_phone: "972501234567",
  delivery_address: null, note: null, proposal: null, created_at: "2026-12-08T10:00:00Z", expires_at: null,
  age_declared: false, has_estimate: false, repeat: null, paid_at: null, ...over,
});

beforeEach(() => vi.clearAllMocks());

describe("the payment log", () => {
  it("with no payment shows only the add button", () => {
    wrap(<OrderPayments order={order()} onChanged={vi.fn()} />);
    expect(screen.getByTestId("order-payment-add").textContent).toBe(T.add);
    expect(screen.queryByTestId("order-payments-progress")).toBeNull();
    expect(screen.queryAllByTestId("order-payment-row")).toHaveLength(0);
  });

  it("one deposit shows what was paid and the balance by the pickup day", () => {
    wrap(<OrderPayments order={order({ payments: [pay(1, 10000)], paid_agorot: 10000, left_to_pay_agorot: 22000 })} onChanged={vi.fn()} />);
    expect(screen.getByTestId("order-payments-progress").textContent).toContain("שולמו 100\u00A0₪ מתוך 320\u00A0₪");
    const left = screen.getByTestId("order-payments-left").textContent;
    expect(left).toContain("יתרה לתשלום: 220\u00A0₪, עד");
    expect(left).toContain("11.12");
    expect(screen.getByTestId("order-payment-row").textContent).toBe("100\u00A0₪ · ביט · 8.12");
  });

  it("many payments each get a row; a past pickup day drops «עד»", () => {
    const payments = [pay(1, 5000), pay(2, 6000, "cash", "2026-12-09")];
    wrap(<OrderPayments order={order({ slot_start: "2026-12-01T07:00:00Z", payments, paid_agorot: 11000, left_to_pay_agorot: 21000 })} onChanged={vi.fn()} />);
    const rows = screen.getAllByTestId("order-payment-row");
    expect(rows.map((r) => r.textContent)).toEqual(["50\u00A0₪ · ביט · 8.12", "60\u00A0₪ · מזומן · 9.12"]);
    expect(screen.getByTestId("order-payments-left").textContent).toBe("יתרה לתשלום: 210\u00A0₪");
  });

  it("a paid order has no add button and no balance", () => {
    wrap(<OrderPayments order={order({ paid_at: "2026-12-09T08:00:00Z", payments: [pay(1, 32000)], paid_agorot: 32000 })} onChanged={vi.fn()} />);
    expect(screen.queryByTestId("order-payment-add")).toBeNull();
    expect(screen.queryByTestId("order-payments-left")).toBeNull();
  });

  it("the form opens with the balance, saves agorot and closes", async () => {
    const onChanged = vi.fn();
    api.post.mockResolvedValue({ data: answer({ payments: [pay(1, 32000, "cash", "2026-12-09")], paid_agorot: 32000 }) });
    wrap(<OrderPayments order={order()} onChanged={onChanged} />);
    fireEvent.click(screen.getByTestId("order-payment-add"));
    const form = screen.getByTestId("order-payment-form");
    expect(within(form).getByTestId("order-payment-amount").value).toBe("320");
    fireEvent.click(within(form).getByRole("radio", { name: "מזומן" }));
    fireEvent.click(within(form).getByTestId("order-payment-save"));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(api.post).toHaveBeenCalledWith(`/producers/me/product-orders/${ID}/payments`, {
      amount_agorot: 32000,
      method: "cash",
      idempotency_key: expect.any(String),
    });
    await waitFor(() => expect(screen.queryByTestId("order-payment-form")).toBeNull());
  });

  it("no answer: says it is not clear, and the same payment is sent again under its key", async () => {
    api.post.mockRejectedValueOnce(new Error("Network Error")).mockResolvedValue({ data: answer({}) });
    wrap(<OrderPayments order={order()} onChanged={vi.fn()} />);
    fireEvent.click(screen.getByTestId("order-payment-add"));
    fireEvent.click(screen.getByTestId("order-payment-save"));
    expect(await screen.findByText(T.no_answer)).toBeTruthy();
    fireEvent.click(screen.getByTestId("order-payment-save"));
    await waitFor(() => expect(screen.queryByTestId("order-payment-form")).toBeNull());
    fireEvent.click(screen.getByTestId("order-payment-add"));
    fireEvent.click(screen.getByTestId("order-payment-save"));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(3));
    const [first, second, third] = api.post.mock.calls.map(([, body]) => body.idempotency_key);
    expect(first).toBeTruthy();
    expect(second).toBe(first);
    expect(third).not.toBe(first);
  });

  it("a lost answer, then the order shows that payment: the same amount again is a second payment", async () => {
    api.post.mockRejectedValue(new Error("Network Error"));
    const { rerender } = wrap(<OrderPayments order={order()} onChanged={vi.fn()} />);
    fireEvent.click(screen.getByTestId("order-payment-add"));
    fireEvent.change(screen.getByTestId("order-payment-amount"), { target: { value: "150" } });
    fireEvent.click(screen.getByTestId("order-payment-save"));
    await screen.findByText(T.no_answer);
    rerender(intl(<OrderPayments order={order({ payments: [pay(1, 15000)], paid_agorot: 15000, left_to_pay_agorot: 17000 })} onChanged={vi.fn()} />));
    fireEvent.change(screen.getByTestId("order-payment-amount"), { target: { value: "150" } });
    fireEvent.click(screen.getByTestId("order-payment-save"));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    const [first, second] = api.post.mock.calls.map(([, body]) => body);
    expect(second.amount_agorot).toBe(first.amount_agorot);
    expect(second.idempotency_key).not.toBe(first.idempotency_key);
  });

  it("a lost answer, then the card is closed and opened again: the same key", async () => {
    api.post.mockRejectedValue(new Error("Network Error"));
    const send = async () => {
      const { unmount } = wrap(<OrderPayments order={order()} onChanged={vi.fn()} />);
      fireEvent.click(screen.getByTestId("order-payment-add"));
      fireEvent.click(screen.getByTestId("order-payment-save"));
      await screen.findByText(T.no_answer);
      unmount();
    };
    await send();
    await send();
    const [first, second] = api.post.mock.calls.map(([, body]) => body.idempotency_key);
    expect(second).toBe(first);
  });

  it("another amount after a lost answer is another payment", async () => {
    api.post.mockRejectedValue({ response: { status: 502, data: "" } });
    wrap(<OrderPayments order={order()} onChanged={vi.fn()} />);
    fireEvent.click(screen.getByTestId("order-payment-add"));
    fireEvent.click(screen.getByTestId("order-payment-save"));
    await screen.findByText(T.no_answer);
    fireEvent.change(screen.getByTestId("order-payment-amount"), { target: { value: "50" } });
    fireEvent.click(screen.getByTestId("order-payment-save"));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    const [first, second] = api.post.mock.calls.map(([, body]) => body.idempotency_key);
    expect(second).not.toBe(first);
  });

  it("a zero amount is refused on screen and nothing is sent", () => {
    wrap(<OrderPayments order={order()} onChanged={vi.fn()} />);
    fireEvent.click(screen.getByTestId("order-payment-add"));
    fireEvent.change(screen.getByTestId("order-payment-amount"), { target: { value: "0" } });
    fireEvent.click(screen.getByTestId("order-payment-save"));
    expect(screen.getByText(T.amount_invalid)).toBeTruthy();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("cancel closes the form", () => {
    wrap(<OrderPayments order={order()} onChanged={vi.fn()} />);
    fireEvent.click(screen.getByTestId("order-payment-add"));
    fireEvent.click(screen.getByText(he.dashboard.producer.orders.staff_leave_cancel));
    expect(screen.queryByTestId("order-payment-form")).toBeNull();
  });

  it("delete calls the server and hands back the order", async () => {
    const onChanged = vi.fn();
    api.delete.mockResolvedValue({ data: answer({ payments: [], paid_agorot: 0 }) });
    wrap(<OrderPayments order={order({ payments: [pay(1, 10000)], paid_agorot: 10000, left_to_pay_agorot: 22000 })} onChanged={onChanged} />);
    fireEvent.click(screen.getByRole("button", { name: T.delete }));
    confirmAsked(api.delete);
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(api.delete).toHaveBeenCalledWith(`/producers/me/product-orders/${ID}/payments/${pay(1, 0).id}`);
  });

  it("a server error is shown in Hebrew", async () => {
    api.post.mockRejectedValue({ response: { data: { detail: { code: "order_payment_future_day", message: "תאריך התשלום לא יכול להיות אחרי היום" } } } });
    wrap(<OrderPayments order={order()} onChanged={vi.fn()} />);
    fireEvent.click(screen.getByTestId("order-payment-add"));
    fireEvent.click(screen.getByTestId("order-payment-save"));
    expect(await screen.findByText("תאריך התשלום לא יכול להיות אחרי היום")).toBeTruthy();
  });

  it("marked paid by hand with less logged shows no balance line", () => {
    wrap(<OrderPayments order={order({ paid_at: "2026-12-09T08:00:00Z", payments: [pay(1, 10000)], paid_agorot: 10000, left_to_pay_agorot: 22000 })} onChanged={vi.fn()} />);
    expect(screen.getByTestId("order-payments-progress")).toBeTruthy();
    expect(screen.queryByTestId("order-payments-left")).toBeNull();
  });

  it("one payment with the form open keeps the row and offers the balance", () => {
    wrap(<OrderPayments order={order({ payments: [pay(1, 10000)], paid_agorot: 10000, left_to_pay_agorot: 22000 })} onChanged={vi.fn()} />);
    fireEvent.click(screen.getByTestId("order-payment-add"));
    expect(screen.getAllByTestId("order-payment-row")).toHaveLength(1);
    expect(screen.getByTestId("order-payment-amount").value).toBe("220");
    expect(screen.queryByTestId("order-payment-add")).toBeNull();
  });

  it("many payments with the form open keep every row", () => {
    wrap(<OrderPayments order={order({ payments: [pay(1, 5000), pay(2, 6000)], paid_agorot: 11000, left_to_pay_agorot: 21000 })} onChanged={vi.fn()} />);
    fireEvent.click(screen.getByTestId("order-payment-add"));
    expect(screen.getAllByTestId("order-payment-row")).toHaveLength(2);
    expect(screen.getByTestId("order-payment-amount").value).toBe("210");
  });

  it("a pickup today keeps «עד»", () => {
    wrap(<OrderPayments order={order({ slot_start: "2026-12-09T15:00:00Z", payments: [pay(1, 10000)], paid_agorot: 10000, left_to_pay_agorot: 22000 })} onChanged={vi.fn()} />);
    expect(screen.getByTestId("order-payments-left").textContent).toContain("עד");
  });

  it("an amount with a comma is taken", async () => {
    api.post.mockResolvedValue({ data: answer({ payments: [pay(1, 5050)], paid_agorot: 5050 }) });
    wrap(<OrderPayments order={order()} onChanged={vi.fn()} />);
    fireEvent.click(screen.getByTestId("order-payment-add"));
    fireEvent.change(screen.getByTestId("order-payment-amount"), { target: { value: "50,5" } });
    fireEvent.click(screen.getByTestId("order-payment-save"));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1].amount_agorot).toBe(5050);
  });
});

describe("the log on the order card", () => {
  it("a pending order shows neither the mark nor the log", () => {
    wrap(<OrderPaidControl order={order({ status: "pending" })} onChanged={vi.fn()} />);
    expect(screen.queryByTestId("order-paid-control")).toBeNull();
    expect(screen.queryByTestId("order-payments")).toBeNull();
  });

  it("a cancelled order with a deposit keeps its log, with no mark and no add", () => {
    wrap(<OrderPaidControl order={order({ status: "cancelled", payments: [pay(1, 10000)], paid_agorot: 10000, left_to_pay_agorot: 22000 })} onChanged={vi.fn()} />);
    expect(screen.getAllByTestId("order-payment-row")).toHaveLength(1);
    expect(screen.queryByTestId("order-paid-mark")).toBeNull();
    expect(screen.queryByTestId("order-payment-add")).toBeNull();
  });
});
