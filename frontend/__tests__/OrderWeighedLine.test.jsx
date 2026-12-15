// @ts-check
// MEH-3962 persona day (15/12, a farm that sells by weight): a line of a
// product priced per 100 g or per kilo is printed as its weight on the owner's
// order card, not as a count («3 × עגבניות שרי» read as three boxes).
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

import OrderCard from "@/components/dashboard/orders/OrderCard";
import OrderDaySheet from "@/components/dashboard/orders/OrderDaySheet";
import { weighedAmount } from "@/lib/product-orders";
import { isolate } from "@/lib/bidi";

const HOUR_MS = 60 * 60 * 1000; // eslint-disable-line no-magic-numbers -- an hour from now

/** @param {{ name: string, qty: number, unit: string }} line */
const item = ({ name, qty, unit }) => ({ name, qty, unit_price_agorot: 800, price_unit: unit, price_is_estimate: unit !== "unit", contains_alcohol: false });
const TOMATO_300G = { name: "עגבניות שרי", qty: 3, unit: "100g" }; // three 100 g steps
const TOMATO_1500G = { name: "עגבניות שרי", qty: 15, unit: "100g" }; // fifteen 100 g steps

/** @param {any[]} items */
function show(items) {
  const start = new Date(Date.now() + HOUR_MS).toISOString();
  const order = {
    id: "o-1", status: "pending", fulfilment: "pickup", slot_start: start, slot_end: start, items,
    estimated_total_agorot: 5600, final_total_agorot: null, delivery_fee_agorot: 0,
    customer_name: "מיכל", customer_phone: "972501234567", delivery_address: null, delivery_city: null,
    place_label: null, note: null, expires_at: null, age_declared: false, has_estimate: true,
  };
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <ul><OrderCard order={order} onChanged={() => {}} /></ul>
    </NextIntlClientProvider>,
  );
  return [...screen.getByTestId("order-lines").querySelectorAll("li")].map((li) => li.textContent);
}

describe("a weighed order line names its weight (MEH-3962)", () => {
  it("100 g steps under a kilo read in grams, a kilo product in kilos, a counted one as a count", () => {
    const lines = show([item(TOMATO_300G), item({ name: "תפוחי אדמה", qty: 2, unit: "kg" }), item({ name: "חלה", qty: 2, unit: "unit" })]);
    expect(lines).toEqual([`300 גרם ${isolate("עגבניות שרי")}`, `2 ק״ג ${isolate("תפוחי אדמה")}`, `2 × ${isolate("חלה")}`]);
  });

  it("a kilo and more of 100 g steps reads in kilos", () => {
    expect(show([item(TOMATO_1500G)])).toEqual([`1.5 ק״ג ${isolate("עגבניות שרי")}`]);
  });

  it("the day sheet's pack list, the one printed and packed from, reads the weight too", () => {
    const line = (name, confirmed, unit) => ({ product_id: null, variant_id: null, name, variant_name: null, confirmed, waiting: 0, price_unit: unit, add_ons: [] });
    render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderDaySheet groups={{ pickups: [], deliveries: [] }} packFailed={false} packLines={[line("עגבניות שרי", TOMATO_300G.qty, "100g"), line("חלה", 2, "unit")]} />
      </NextIntlClientProvider>,
    );
    const packed = screen.getAllByTestId("order-day-pack-line").map((li) => li.textContent);
    expect(packed).toEqual([`300 גרם ${isolate("עגבניות שרי")}`, `2 × ${isolate("חלה")}`]);
  });

  it("the rule, without a screen", () => {
    expect(weighedAmount("100g", TOMATO_300G.qty)).toEqual({ grams: 300 });
    expect(weighedAmount("100g", 10)).toEqual({ kg: 1 }); // eslint-disable-line no-magic-numbers -- ten 100 g steps
    expect(weighedAmount("kg", 2)).toEqual({ kg: 2 });
    expect(weighedAmount("box", 2)).toBeNull();
    expect(weighedAmount(undefined, 2)).toBeNull();
  });
});
