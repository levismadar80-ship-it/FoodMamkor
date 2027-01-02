// @ts-check
// Sapir 15/12: a buyer who tapped «אני מגיע/ה לאסוף» on the day-before
// WhatsApp shows on the owner's order card as «אישרו בוואטסאפ שיגיעו לאסוף»; no tap, no words.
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
function show(over) {
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <OrderCard order={order(over)} onChanged={() => {}} />
    </NextIntlClientProvider>,
  );
}

describe("order card: the buyer confirmed she is coming", () => {
  it("says «אישרו בוואטסאפ שיגיעו לאסוף» after a tap", () => {
    show({ arrival_confirmed_at: new Date().toISOString() });
    expect(screen.getByTestId("order-arrival-confirmed").textContent).toBe("אישרו בוואטסאפ שיגיעו לאסוף");
  });

  it("still says it once the order is ready", () => {
    show({ status: "ready", arrival_confirmed_at: new Date().toISOString() });
    expect(screen.getByTestId("order-arrival-confirmed")).toBeTruthy();
  });

  it.each(["cancelled", "no_show", "handed"])("says nothing once the order is %s", (status) => {
    show({ status, arrival_confirmed_at: new Date().toISOString() });
    expect(screen.queryByTestId("order-arrival-confirmed")).toBeNull();
  });

  it("says nothing without a tap", () => {
    show({ arrival_confirmed_at: null });
    expect(screen.queryByTestId("order-arrival-confirmed")).toBeNull();
  });
});

// Sapir 16/12: «לא מסתדר לי» on the v4 reminder, and a reminder with buttons
// that got no answer yet. One line at most; «לא מסתדר לי» wins.
describe("order card: what the buyer answered to the reminder", () => {
  const NOW = new Date().toISOString();
  const LINES = ["order-arrival-cant", "order-arrival-confirmed", "order-arrival-unanswered"];
  /** The answer lines on screen now, in LINES order. */
  const visibleLines = () => LINES.filter((id) => screen.queryByTestId(id) !== null);

  it("asks the business to call back after «לא מסתדר לי»", () => {
    show({ arrival_asked_at: NOW, arrival_cant_at: NOW });
    expect(visibleLines()).toEqual(["order-arrival-cant"]);
    expect(screen.getByTestId("order-arrival-cant").textContent).toBe("התקבלה תשובה בוואטסאפ: \"לא מסתדר לי\". כדאי לחזור ללקוח לתיאום.");
  });

  it("shows «לא מסתדר לי» over a confirm, if both came through", () => {
    show({ arrival_asked_at: NOW, arrival_cant_at: NOW, arrival_confirmed_at: NOW });
    expect(visibleLines()).toEqual(["order-arrival-cant"]);
  });

  it("says no answer yet once a reminder with buttons went out", () => {
    show({ arrival_asked_at: NOW });
    expect(visibleLines()).toEqual(["order-arrival-unanswered"]);
    expect(screen.getByTestId("order-arrival-unanswered").textContent).toBe("עוד לא ענו לתזכורת בוואטסאפ");
  });

  it("says nothing when no reminder with buttons went out", () => {
    show({});
    expect(visibleLines()).toEqual([]);
  });

  it.each(["cancelled", "no_show", "handed", "pending"])("says nothing of «לא מסתדר לי» once the order is %s", (status) => {
    show({ status, arrival_asked_at: NOW, arrival_cant_at: NOW });
    expect(visibleLines()).toEqual([]);
  });
});

// 27/12: WhatsApp failed for good, or the number asked us to stop, and there
// was no email either: only a call from the business tells the buyer.
describe("order card: our message did not reach the buyer", () => {
  it.each(["confirmed", "declined", "cancelled"])("asks the business to call when the order is %s", (status) => {
    show({ status, buyer_not_reached: true });
    expect(screen.getByTestId("order-buyer-not-reached").textContent).toBe(he.dashboard.producer.orders.buyer_not_reached);
  });

  it("says nothing when the buyer was told", () => {
    show({ buyer_not_reached: false });
    expect(screen.queryByTestId("order-buyer-not-reached")).toBeNull();
  });
});
