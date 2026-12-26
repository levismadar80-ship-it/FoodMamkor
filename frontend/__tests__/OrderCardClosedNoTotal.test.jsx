// @ts-check
// MEH-4467: a declined, cancelled or expired order asks for no money, so the
// owner's card shows no «לתשלום», unless the buyer had already paid.
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

import OrderCard from "@/components/dashboard/orders/OrderCard";

const START = "2026-12-22T10:00:00Z";

/** @param {Record<string, any>} over */
function draw(over) {
  const order = {
    id: "o-1", status: "confirmed", fulfilment: "pickup", slot_start: START, slot_end: START,
    items: [{ name: "חלה", qty: 2, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
    estimated_total_agorot: 5600, final_total_agorot: null, delivery_fee_agorot: 0,
    customer_name: "נועה", customer_phone: "972501234567", delivery_address: null, delivery_city: null,
    place_label: null, note: null, expires_at: null, age_declared: false, has_estimate: false, paid_at: null,
    ...over,
  };
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <OrderCard order={order} onChanged={() => {}} />
    </NextIntlClientProvider>,
  );
}

describe("OrderCard total on a closed order", () => {
  it.each(["declined", "cancelled", "expired"])("%s shows no amount to pay", (status) => {
    draw({ status });
    expect(screen.queryByTestId("order-total")).toBeNull();
  });

  it.each(["confirmed", "handed", "no_show"])("%s keeps the amount", (status) => {
    draw({ status });
    expect(screen.getByTestId("order-total")).toBeTruthy();
  });

  it("keeps the amount of a cancelled order that was already paid", () => {
    draw({ status: "cancelled", paid_at: START });
    expect(screen.getByTestId("order-total")).toBeTruthy();
  });
});

describe("OrderCard total once paid", () => {
  it("reads as the order's sum, not as money to collect", () => {
    draw({ status: "handed", paid_at: START });
    expect(screen.getByTestId("order-total").textContent).toBe("סה״כ: 56\u00a0₪");
  });
});

describe("labels where nothing is owed", () => {
  it.each([
    ["no_show", {}],
    ["cancelled", { paid_agorot: 1000 }],
  ])("%s reads «סה״כ»", (status, over) => {
    draw({ status, ...over });
    expect(screen.getByTestId("order-total").textContent).toMatch(/^סה״כ:/);
  });

  it("a fallen-through card names no delivery fee", () => {
    draw({ status: "declined", delivery_fee_agorot: 3500 });
    expect(screen.queryByText(/משלוח .*₪/)).toBeNull();
  });
});
