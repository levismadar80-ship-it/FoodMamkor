// Refs MEH-4467 — the order settings say a second time what the business page
// says about delivery. The parcel is edited in the shop editor only
// (DeliveryOnePlace.test.jsx); the minimum order names the delivery minimum.
import { NextIntlClientProvider } from "next-intl";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import he from "@/messages/he.json";
import OrderSettingsCard, { toBody } from "@/components/dashboard/orders/OrderSettingsCard";
import { afterNotice, pageDelivery, pageTerms, shippingBody, shippingForm } from "@/lib/order-delivery-terms";
import { deliverySlotsForCity } from "@/lib/order-delivery-days";

vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("./helpers/plain-link")).PlainLink,
}));

const SETTINGS = {
  enabled: true, business_id_number: "512345679", lead_time_hours: 24, auto_confirm: false, auto_confirm_repeats: false,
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

describe("delivery in the order settings", () => {
  const row = () => screen.queryByTestId("orders-delivery-elsewhere");
  it("is one line with a link to the shop, and nothing to fill", () => {
    show(ME, { shipping_enabled: true, shipping_fee_agorot: 3500 });
    expect(row()).toHaveTextContent("לקוחות מכל הארץ יכולים להזמין");
    expect(row().querySelector("a")).toHaveAttribute("href", "/producer/dashboard/edit#delivery");
    expect(screen.queryByTestId("orders-shipping")).toBeNull();
  });
  it("is not shown before ordering is on", () => {
    show(ME, { enabled: false });
    expect(row()).toBeNull();
  });
  it("does not send the parcel's fields, so a save here cannot change them", () => {
    const { body } = toBody({ ...SETTINGS, cap: "", minimum: "", businessId: "512345679" });
    expect(Object.keys(body).filter((key) => key.startsWith("shipping"))).toEqual([]);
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

describe("more than a week's notice", () => {
  const chosen = () => screen.getByTestId("orders-lead").selectedOptions?.[0]?.textContent ?? screen.getByTestId("orders-lead").textContent;
  it("says the page's days, which is what customers are held to", () => {
    show({ ...ME, order_lead_days: 14 }, { lead_time_hours: 168 });
    expect(chosen()).toContain("14 ימים מראש");
  });
  it("stays a week when the page says no more", () => {
    show({ ...ME, order_lead_days: null }, { lead_time_hours: 168 });
    expect(chosen()).toContain("שבוע מראש");
  });  it("forgets the page's days once another notice is saved, keeps them otherwise", () => {
    const page = pageDelivery({ ...ME, order_lead_days: 14 });
    expect(afterNotice(page, { lead_time_hours: 168 }, { lead_time_hours: 48 })?.leadDays).toBeNull();
    expect(afterNotice(page, { lead_time_hours: 168 }, { lead_time_hours: 168 })).toBe(page);
  });
});

describe("the parcel's price, from the saved settings to the form and back", () => {
  const SAVED = { shipping_enabled: true, shipping_fee_agorot: 3550, shipping_free_above_agorot: 30000, shipping_transit_days: 3 };
  it.each([
    ["a fee with agorot", SAVED],
    ["free, which is not the same as no price", { ...SAVED, shipping_fee_agorot: 0 }],
    ["never free above a sum", { ...SAVED, shipping_free_above_agorot: null }],
  ])("%s comes back as it was", (_, saved) => {
    expect(shippingBody(shippingForm(saved), null)).toEqual({ body: saved });
  });
  it("a price never written stays empty on screen and is asked for", () => {
    const form = shippingForm({ ...SAVED, shipping_fee_agorot: null });
    expect(form.shippingFee).toBe("");
    expect(shippingBody(form, null)).toEqual({ problem: "shipping_fee_required" });
  });
  it("the page's empty price is none, and 0 is free", () => {
    const form = { offersDelivery: true, nationwide: true, fee: "", freeAbove: "", dmax: "" };
    expect(pageTerms(form)).toEqual({ nationwide: true, fee: null, freeAbove: null, daysMax: null });
    expect(pageTerms({ ...form, fee: "0" }).fee).toBe(0);
    expect(pageTerms({ ...form, offersDelivery: false }).nationwide).toBe(false);
  });
});
