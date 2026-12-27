// @ts-check
// MEH-3962: the owner's order card says what is left after her cost, from the
// server's `margin`; no margin (no cost, a weighed line, an old order) → no line.
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

import OrderCard from "@/components/dashboard/orders/OrderCard";

const HOUR_MS = 60 * 60 * 1000; // eslint-disable-line no-magic-numbers -- an hour from now

/** @param {Record<string, any>} over */
function order(over) {
  const start = new Date(Date.now() + HOUR_MS).toISOString();
  return {
    id: "o-1", status: "pending", fulfilment: "pickup", slot_start: start, slot_end: start,
    items: [{ name: "חלה", qty: 2, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
    estimated_total_agorot: 5600, final_total_agorot: null, delivery_fee_agorot: 0,
    customer_name: "נועה", customer_phone: "972501234567", delivery_address: null, delivery_city: null,
    place_label: null, note: null, expires_at: null, age_declared: false, has_estimate: false,
    ...over,
  };
}

/** @param {Record<string, any>} over */
function show(over) {
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <OrderCard order={order(over)} onChanged={() => {}} />
    </NextIntlClientProvider>,
  );
}

describe("order card: what is left after the cost", () => {
  it("shows the amount left", () => {
    show({ margin: { materials_agorot: 2000, labour_agorot: 1000, left_agorot: 2600 } });
    expect(screen.getByTestId("order-margin").textContent).toBe("הרווח מההזמנה אחרי עלות המוצרים: 26\u00A0₪");
  });

  it("says by how much the cost is over the price", () => {
    show({ margin: { materials_agorot: 5000, labour_agorot: 1000, left_agorot: -400 } });
    expect(screen.getByTestId("order-margin").textContent).toBe("העלות גבוהה מסכום ההזמנה ב-4\u00A0₪");
  });

  it("shows nothing without a margin", () => {
    show({ margin: null });
    expect(screen.queryByTestId("order-margin")).toBeNull();
  });
});
