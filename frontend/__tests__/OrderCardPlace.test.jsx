// @ts-check
// MEH-4205: with two or more pickup points, or delivery zones, the order card
// names the order's place under the slot line. One place: no line.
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
    id: "o-1",
    status: "pending",
    fulfilment: "pickup",
    slot_start: start,
    slot_end: start,
    items: [{ name: "חלה", qty: 1, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
    estimated_total_agorot: 2800,
    final_total_agorot: null,
    delivery_fee_agorot: 0,
    customer_name: "נועה",
    customer_phone: "972501234567",
    delivery_address: null,
    delivery_city: null,
    place_label: null,
    note: null,
    expires_at: null,
    age_declared: false,
    has_estimate: false,
    ...over,
  };
}

/** @param {Record<string, any>} over */
function show(over) {
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <ul><OrderCard order={order(over)} onChanged={() => {}} /></ul>
    </NextIntlClientProvider>,
  );
}

describe("OrderCard: the order's place (MEH-4205)", () => {
  it("a pickup at a point names the point", () => {
    show({ place_label: "שוק הנמל, חיפה" });
    expect(screen.getByTestId("order-place").textContent).toBe("נקודת איסוף: ⁨שוק הנמל, חיפה⁩");
  });

  it("a point whose own name says the city says it once (MEH-4467)", () => {
    show({ place_label: "דוכן בחיפה, חיפה" });
    expect(screen.getByTestId("order-place").textContent).toBe("נקודת איסוף: ⁨דוכן בחיפה⁩");
  });

  it("a delivery in a zone names the zone", () => {
    show({ fulfilment: "delivery", delivery_fee_agorot: 2000, place_label: "צפון" });
    expect(screen.getByTestId("order-place").textContent).toBe("אזור משלוח: ⁨צפון⁩");
  });

  it("an order with no place (one place, or an older order) has no line", () => {
    show({});
    expect(screen.queryByTestId("order-place")).toBeNull();
  });
});

describe("OrderCard: a returning customer (Refs MEH-3962)", () => {
  it("one order: no tag", () => {
    show({ customer_orders: 1 });
    expect(screen.queryByTestId("order-repeat-customer")).toBeNull();
  });

  it("two orders: the tag in the dual form", () => {
    show({ customer_orders: 2 });
    expect(screen.getByTestId("order-repeat-customer").textContent).toBe("לקוח חוזר · שתי הזמנות");
  });

  it("many orders: the number", () => {
    show({ customer_orders: 7 });
    expect(screen.getByTestId("order-repeat-customer").textContent).toBe("לקוח חוזר · 7 הזמנות");
  });
});
