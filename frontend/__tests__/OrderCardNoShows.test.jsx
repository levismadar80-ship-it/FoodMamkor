// @ts-check
// MEH-4769: the owner sees how many times this customer did not come in the
// last year, on the order card and in «הלקוחות שלכם». Real he.json,
// so a broken plural is read, not mocked. Cells: 0 / 1 / 2 / many.
// Discrimination: render from 0 → the «0» cells go red; drop the plural → the
// 1 / 2 cells go red.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
import api from "@/lib/api";

import OrderCard from "@/components/dashboard/orders/OrderCard";
import OrderCustomersCard from "@/components/dashboard/orders/OrderCustomersCard";

const HOUR_MS = 60 * 60 * 1000; // eslint-disable-line no-magic-numbers -- an hour from now
const NOW = new Date("2026-12-21T10:00:00Z");

// Only the clock is frozen; real timers keep findBy* working.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterAll(() => {
  vi.useRealTimers();
});

/** @param {Record<string, any>} over */
function order(over) {
  const start = new Date(Date.now() + HOUR_MS).toISOString();
  return {
    id: "o-1", status: "confirmed", fulfilment: "pickup", slot_start: start, slot_end: start,
    items: [{ name: "חלה", qty: 2, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
    estimated_total_agorot: 5600, final_total_agorot: null, delivery_fee_agorot: 0,
    customer_name: "נועה", customer_phone: "972501234567", delivery_address: null, delivery_city: null,
    place_label: null, note: null, expires_at: null, age_declared: false, has_estimate: false,
    paid_at: new Date().toISOString(),
    ...over,
  };
}

/** @param {Record<string, any>} over */
function showCard(over) {
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderCard order={order(over)} onChanged={() => {}} />
    </NextIntlClientProvider>,
  );
}

describe("order card: no-shows in the last year", () => {
  it("says nothing at 0", () => {
    showCard({ customer_no_shows: 0 });
    expect(screen.queryByTestId("order-customer-no-shows")).toBeNull();
  });

  it("says nothing when the field is missing", () => {
    showCard({});
    expect(screen.queryByTestId("order-customer-no-shows")).toBeNull();
  });

  it.each([
    [1, "לא הגיע אליכם פעם אחת בשנה האחרונה"],
    [2, "לא הגיע אליכם פעמיים בשנה האחרונה"],
    [5, "לא הגיע אליכם 5 פעמים בשנה האחרונה"],
  ])("at %i says «%s»", (count, text) => {
    showCard({ customer_no_shows: count });
    expect(screen.getByTestId("order-customer-no-shows").textContent).toBe(text);
  });
});

describe("customers list: no-shows per customer", () => {
  /** @param {any[]} rows */
  function showList(rows) {
    // @ts-ignore -- vi.mock
    api.get.mockResolvedValueOnce({ data: { customers: rows } });
    render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderCustomersCard />
      </NextIntlClientProvider>,
    );
  }
  const row = (/** @type {number} */ noShows) => ({
    name: "נועה", phone: "972501234567", order_count: 3, last_order_at: "2026-11-19T08:00:00", no_show_count: noShows,
  });

  it("says nothing at 0", async () => {
    showList([row(0)]);
    await screen.findByTestId("orders-customers-row");
    expect(screen.queryByTestId("orders-customers-no-shows")).toBeNull();
  });

  it.each([
    [1, "לא הגיע אליכם פעם אחת בשנה האחרונה"],
    [2, "לא הגיע אליכם פעמיים בשנה האחרונה"],
    [3, "לא הגיע אליכם 3 פעמים בשנה האחרונה"],
  ])("at %i says «%s»", async (count, text) => {
    showList([row(count)]);
    expect((await screen.findByTestId("orders-customers-no-shows")).textContent).toBe(text);
  });
});
