// Refs MEH-4467 — the order settings say a second time what the business page
// says about delivery: the nationwide price and the minimum order. The form
// starts from the page, and names the gap when the two differ.
import { NextIntlClientProvider } from "next-intl";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import he from "@/messages/he.json";
import OrderSettingsCard from "@/components/dashboard/orders/OrderSettingsCard";
import { pageDelivery, shippingGap } from "@/lib/order-delivery-terms";
import { deliverySlotsForCity } from "@/lib/order-delivery-days";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

const SETTINGS = {
  enabled: true, business_id_number: "512345678", lead_time_hours: 24, auto_confirm: false, auto_confirm_repeats: false,
  auto_confirm_slot_cap: null, cancel_cutoff_hours: 24, shabbat_observant: false, min_order_agorot: null,
  slot_minutes: 60, time_mode: "slots", horizon_days: 14, custom_requests: false, custom_lead_days: null,
  shipping_enabled: false, shipping_fee_agorot: null, shipping_free_above_agorot: null, shipping_transit_days: null,
};
const ME = { offers_delivery: true, delivery_nationwide: true, delivery_fee: 35, free_delivery_above: 250, delivery_days_max: 5, delivery_min_order: null, delivery_areas: [] };

const show = (me, settings = {}) =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <OrderSettingsCard settings={{ ...SETTINGS, ...settings }} onSaved={() => {}} page={pageDelivery(me)} />
    </NextIntlClientProvider>
  );
const gap = () => screen.queryByTestId("orders-shipping-gap");

describe("nationwide shipping beside the page's nationwide delivery", () => {
  it("starts from the page's price, free amount and days, and then has nothing to warn about", () => {
    show(ME);
    fireEvent.click(screen.getByTestId("orders-shipping"));
    expect(screen.getByTestId("orders-shipping-fee")).toHaveValue("35");
    expect(screen.getByTestId("orders-shipping-free")).toHaveValue("250");
    expect(screen.getByTestId("orders-shipping-days")).toHaveValue("5");
    expect(gap()).toBeNull();
  });

  it("keeps a price already written here, and says the two prices differ", () => {
    show(ME, { shipping_fee_agorot: 5000 });
    fireEvent.click(screen.getByTestId("orders-shipping"));
    expect(screen.getByTestId("orders-shipping-fee")).toHaveValue("50");
    expect(gap()).toHaveTextContent("35 ₪, וכאן 50 ₪");
    expect(gap().querySelector("a")).toHaveAttribute("href", "/producer/dashboard/edit#delivery");
  });

  it("says when the page does not mention nationwide delivery", () => {
    show({ ...ME, delivery_nationwide: false }, { shipping_enabled: true, shipping_fee_agorot: 3500 });
    expect(gap()).toHaveTextContent("לא כתוב שאתם שולחים לכל הארץ");
  });

  it("compares the free amount only when the parcel costs something", () => {
    const form = { shipping_enabled: true, shippingFee: "35", shippingFreeAbove: "400" };
    expect(shippingGap(form, pageDelivery(ME))).toEqual({ key: "free_differs" });
    expect(shippingGap({ ...form, shippingFreeAbove: "250" }, pageDelivery(ME))).toBeNull();
    expect(shippingGap({ ...form, shippingFee: "0" }, pageDelivery({ ...ME, delivery_fee: 0 }))).toBeNull();
  });

  it("says nothing while shipping is off or the page could not be read", () => {
    show({ ...ME, delivery_nationwide: false });
    expect(gap()).toBeNull();
    expect(shippingGap({ shipping_enabled: true, shippingFee: "35", shippingFreeAbove: "" }, pageDelivery(null))).toBeNull();
  });
});

describe("the order minimum beside the delivery minimum", () => {
  const both = () => screen.queryByTestId("orders-min-both");
  it("no delivery minimum: no line", () => {
    show(ME, { min_order_agorot: 10000 });
    expect(both()).toBeNull();
  });
  it("one: names it", () => {
    show({ ...ME, delivery_min_order: 150 }, { min_order_agorot: 10000 });
    expect(both()).toHaveTextContent("150 ₪, והגבוה קובע");
  });
  it("several, by area: says so without a number", () => {
    show({ ...ME, delivery_areas: [{ min_order: 80 }, { min_order: 120 }, { min_order: 120 }] }, { min_order_agorot: 10000 });
    expect(both()).toHaveTextContent("מינימום לפי אזור");
  });
  it("no order minimum written: no line", () => {
    show({ ...ME, delivery_min_order: 150 });
    expect(both()).toBeNull();
  });
});

describe("a city whose zone stopped taking orders (backend order_cutoffs.py)", () => {
  const slot = { start: "2026-12-03T14:00:00Z", fulfilment: "delivery", zone_name: null }; // Thursday 16:00
  const areas = [{ city: "נתניה", zone_name: "השרון", order_cutoff_day: "רביעי", order_cutoff_time: "15:00" }, { city: "חיפה" }];
  const at = (city, iso) => deliverySlotsForCity([slot], areas, city, new Date(iso)).length;
  it("is offered the hour until the cutoff and not after it, while another city still is", () => {
    expect(at("נתניה", "2026-12-02T12:59:00Z")).toBe(1);
    expect(at("נתניה", "2026-12-02T13:00:00Z")).toBe(0);
    expect(at("נתניה", "2026-12-03T06:00:00Z")).toBe(0);
    expect(at("חיפה", "2026-12-03T06:00:00Z")).toBe(1);
  });
});
