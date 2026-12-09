/**
 * MEH-3962 — the payment log on the business's order card (deposit, then the
 * balance), after Cake it.
 *
 * Cells: 0 payments (only «הוספת תשלום») · 1 (progress, balance by the pickup
 * day) · many (each row) × form closed / open; a past pickup day (no «עד»);
 * marked paid (no add button); save posts agorot and closes; a zero amount is
 * refused on screen; delete; a server error shows. Real he.json.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/use-israel-today", () => ({ default: () => "2026-12-09", useNow: () => new Date("2026-12-09T10:00:00Z") }));

import api from "@/lib/api";
import OrderPayments from "@/components/dashboard/orders/OrderPayments";

const T = he.dashboard.producer.orders.payments;
const ID = "0a000000-0000-4000-8000-000000000001";

const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      {ui}
    </NextIntlClientProvider>,
  );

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
    wrap(<OrderPayments order={order({ payments: [pay(1, 10000)], paid_agorot: 10000 })} onChanged={vi.fn()} />);
    expect(screen.getByTestId("order-payments-progress").textContent).toContain("שולמו 100 ₪ מתוך 320 ₪");
    const left = screen.getByTestId("order-payments-left").textContent;
    expect(left).toContain("יתרה לתשלום: 220 ₪, עד");
    expect(left).toContain("11.12");
    expect(screen.getByTestId("order-payment-row").textContent).toBe("100 ₪ · ביט · 8.12");
  });

  it("many payments each get a row; a past pickup day drops «עד»", () => {
    const payments = [pay(1, 5000), pay(2, 6000, "cash", "2026-12-09")];
    wrap(<OrderPayments order={order({ slot_start: "2026-12-01T07:00:00Z", payments, paid_agorot: 11000 })} onChanged={vi.fn()} />);
    const rows = screen.getAllByTestId("order-payment-row");
    expect(rows.map((r) => r.textContent)).toEqual(["50 ₪ · ביט · 8.12", "60 ₪ · מזומן · 9.12"]);
    expect(screen.getByTestId("order-payments-left").textContent).toBe("יתרה לתשלום: 210 ₪");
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
      paid_on: "2026-12-09",
    });
    await waitFor(() => expect(screen.queryByTestId("order-payment-form")).toBeNull());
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
    wrap(<OrderPayments order={order({ payments: [pay(1, 10000)], paid_agorot: 10000 })} onChanged={onChanged} />);
    fireEvent.click(screen.getByRole("button", { name: T.delete }));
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
});
