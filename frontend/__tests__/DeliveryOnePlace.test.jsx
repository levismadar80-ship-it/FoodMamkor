// Refs MEH-4467 (Sapir 25/12): delivery is marked in one place. The parcel by
// post is a box in the shop editor's delivery card and costs what nationwide
// delivery costs there; delivery days follow the order hours.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { NextIntlClientProvider } from "next-intl";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import he from "@/messages/he.json";
import api from "@/lib/api";
import { DeliveryCard } from "@/app/[locale]/producer/dashboard/edit/cards/DeliveryCard";
import { REQUIRED_SETTINGS } from "@/app/[locale]/producer/dashboard/edit/cards/use-order-side";
import { daysWithNoHours, deliveryHourDays, onePrice, pageTerms, shippingForm } from "@/lib/order-delivery-terms";

vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("./helpers/plain-link")).PlainLink,
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));

const D = he.dashboard.producer.delivery;
const S = he.dashboard.producer.orders.settings;
const SETTINGS = {
  producer_id: "11111111-1111-4111-8111-111111111111", enabled: true, business_id_number: "512345679",
  lead_time_hours: 24, auto_confirm: false, auto_confirm_repeats: false, auto_confirm_slot_cap: null,
  cancel_cutoff_hours: 24, shabbat_observant: false, alcohol_licensed: false, min_order_agorot: null, slot_minutes: 60,
  time_mode: "slots", horizon_days: 14, custom_requests: false, custom_lead_days: 3, slot_alerts_waiting: 0,
  shipping_enabled: false, shipping_fee_agorot: null, shipping_free_above_agorot: null, shipping_transit_days: null,
};
const NATIONWIDE = {
  has_physical_location: true, offers_delivery: true, delivery_nationwide: true, delivery_fee: 35,
  free_delivery_above: 250, delivery_days_max: 5, delivery_areas: [],
};
const row = (weekday, zone_name = null) => ({ weekday, start_time: "10:00", end_time: "12:00", fulfilment: "delivery", location_id: null, zone_name });

let stored;
let windows;
beforeEach(() => {
  vi.clearAllMocks();
  stored = { ...SETTINGS };
  windows = [];
  api.get.mockImplementation(async (url) => {
    if (url === "/producers/me/order-settings") return { data: stored };
    if (url === "/producers/me/order-windows") return { data: { windows, delivery_priced: true, pickup_points: [], delivery_zones: [] } };
    return { data: [] };
  });
  api.put.mockImplementation(async (url, body) => {
    if (url !== "/producers/me/order-settings") return { data: {} };
    stored = { ...stored, ...Object.fromEntries(Object.entries(body).filter(([key]) => key !== "seen")) };
    return { data: stored };
  });
});

const show = (profile, props = {}) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <DeliveryCard profile={profile} onSave={vi.fn()} {...props} />
    </NextIntlClientProvider>,
  );
const save = () => fireEvent.click(screen.getByRole("button", { name: D.save_cta }));
const settingsPuts = () => api.put.mock.calls.filter(([url]) => url === "/producers/me/order-settings").map(([, body]) => body);

describe("the parcel in the delivery card", () => {
  it("nationwide: one tick, no second price, and it is saved with the page's price and days", async () => {
    show(NATIONWIDE);
    fireEvent.click(await screen.findByLabelText(S.shipping_also));
    expect(screen.getByTestId("orders-shipping-shared")).toBeInTheDocument();
    expect(screen.queryByTestId("orders-shipping-fee")).toBeNull();
    expect(screen.queryByTestId("orders-shipping-days")).toBeNull();
    save();
    await waitFor(() => expect(settingsPuts()).toHaveLength(1));
    expect(settingsPuts()[0]).toMatchObject({
      shipping_enabled: true, shipping_fee_agorot: 3500, shipping_free_above_agorot: 25000, shipping_transit_days: 5,
      enabled: true, business_id_number: "512345679",
    });
    expect(settingsPuts()[0]).not.toHaveProperty("alcohol_licensed");
    expect((await screen.findAllByText(D.saved)).length).toBeGreaterThan(0);
  });

  it("a new nationwide price is the parcel's too", async () => {
    stored = { ...SETTINGS, shipping_enabled: true, shipping_fee_agorot: 3500, shipping_free_above_agorot: 25000, shipping_transit_days: 5 };
    show(NATIONWIDE);
    await screen.findByTestId("orders-shipping-shared");
    fireEvent.change(screen.getByLabelText(D.fee_label), { target: { value: "40" } });
    expect(screen.queryByTestId("orders-shipping-gap")).toBeNull();
    save();
    await waitFor(() => expect(settingsPuts()).toHaveLength(1));
    expect(settingsPuts()[0].shipping_fee_agorot).toBe(4000);
  });

  it("two prices saved before stay two, are named, and become one only on a tap", async () => {
    stored = { ...SETTINGS, shipping_enabled: true, shipping_fee_agorot: 5000 };
    show(NATIONWIDE);
    expect(await screen.findByTestId("orders-shipping-gap")).toHaveTextContent("משלם 50 ₪, ולמעלה כתוב 35 ₪");
    expect(screen.getByTestId("orders-shipping-fee")).toHaveValue("50");
    fireEvent.change(screen.getByLabelText(D.fee_label), { target: { value: "45" } });
    save();
    expect((await screen.findAllByText(D.saved)).length).toBeGreaterThan(0);
    expect(settingsPuts()).toEqual([]);
    fireEvent.click(screen.getByTestId("orders-shipping-one-price"));
    save();
    await waitFor(() => expect(settingsPuts()).toHaveLength(1));
    expect(settingsPuts()[0].shipping_fee_agorot).toBe(4500);
  });

  it("delivery to chosen cities: the parcel has its own price, and one is required", async () => {
    show({ ...NATIONWIDE, delivery_nationwide: false, delivery_areas: [{ city: "חיפה" }] });
    fireEvent.click(await screen.findByLabelText(S.shipping));
    save();
    expect(await screen.findByText(S.shipping_fee_required)).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("orders-shipping-fee"), { target: { value: "50" } });
    save();
    await waitFor(() => expect(settingsPuts()).toHaveLength(1));
    expect(settingsPuts()[0]).toMatchObject({ shipping_enabled: true, shipping_fee_agorot: 5000 });
  });

  it("no more deliveries: the parcel goes off with them", async () => {
    stored = { ...SETTINGS, shipping_enabled: true, shipping_fee_agorot: 3500, shipping_free_above_agorot: 25000, shipping_transit_days: 5 };
    show(NATIONWIDE);
    await screen.findByTestId("orders-shipping-shared");
    fireEvent.click(screen.getByLabelText(D.offers_delivery));
    expect(screen.queryByTestId("delivery-parcel")).toBeNull();
    save();
    await waitFor(() => expect(settingsPuts()).toHaveLength(1));
    expect(settingsPuts()[0].shipping_enabled).toBe(false);
  });

  it("a price being typed keeps its field, and is not swapped for the page's", async () => {
    stored = { ...SETTINGS, shipping_enabled: true, shipping_fee_agorot: 5000, shipping_free_above_agorot: 25000 };
    show(NATIONWIDE);
    const fee = await screen.findByTestId("orders-shipping-fee");
    fireEvent.change(fee, { target: { value: "" } });
    expect(screen.getByTestId("orders-shipping-fee")).toHaveValue("");
    fireEvent.change(screen.getByTestId("orders-shipping-fee"), { target: { value: "35" } });
    expect(screen.getByTestId("orders-shipping-fee")).toHaveValue("35");
  });

  it("a parcel ticked and then hidden is neither sent nor blocks the save", async () => {
    show({ ...NATIONWIDE, offers_delivery: false, delivery_nationwide: false });
    await waitFor(() => expect(api.get).toHaveBeenCalledWith("/producers/me/order-windows"));
    fireEvent.click(screen.getByLabelText(D.offers_delivery));
    fireEvent.click(await screen.findByTestId("orders-shipping"));
    fireEvent.click(screen.getByLabelText(D.offers_delivery));
    expect(screen.queryByTestId("delivery-parcel")).toBeNull();
    fireEvent.click(screen.getByTestId("delivery-sells-at-markets"));
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(settingsPuts()).toEqual([]);
  });

  it("the parcel is sent with what this screen read, so a newer choice elsewhere wins", async () => {
    stored = { ...SETTINGS, shipping_enabled: true, shipping_fee_agorot: 3500, shipping_free_above_agorot: 25000, shipping_transit_days: 5 };
    show(NATIONWIDE);
    await screen.findByTestId("orders-shipping-shared");
    fireEvent.change(screen.getByLabelText(D.fee_label), { target: { value: "40" } });
    save();
    await waitFor(() => expect(settingsPuts()).toHaveLength(1));
    expect(settingsPuts()[0].seen).toMatchObject({ shipping_enabled: true, shipping_fee_agorot: 3500 });
  });

  it("days on the way saved different from the page's stay", async () => {
    stored = { ...SETTINGS, shipping_enabled: true, shipping_fee_agorot: 3500, shipping_free_above_agorot: 25000, shipping_transit_days: 3 };
    show(NATIONWIDE);
    expect(await screen.findByTestId("orders-shipping-days")).toHaveValue("3");
    fireEvent.change(screen.getByLabelText(D.fee_label), { target: { value: "40" } });
    save();
    await waitFor(() => expect(settingsPuts()).toHaveLength(1));
    expect(settingsPuts()[0]).toMatchObject({ shipping_fee_agorot: 4000, shipping_transit_days: 3 });
  });

  it("is not shown before ordering is on, nor on the admin's copy", async () => {
    stored = { ...SETTINGS, enabled: false };
    const { unmount } = show(NATIONWIDE);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith("/producers/me/order-settings"));
    await Promise.resolve();
    expect(screen.queryByTestId("delivery-parcel")).toBeNull();
    unmount();
    api.get.mockClear();
    stored = { ...SETTINGS };
    show(NATIONWIDE, { saveUrl: "/admin/producers/x" });
    expect(api.get).not.toHaveBeenCalledWith("/producers/me/order-settings");
  });

  it("a failed read is said, and «נסו שוב» brings the parcel", async () => {
    api.get.mockRejectedValueOnce(new Error("network"));
    show(NATIONWIDE);
    expect(await screen.findByText(he.dashboard.producer.section_errors.tools)).toBeInTheDocument();
    expect(screen.queryByTestId("delivery-parcel")).toBeNull();
    fireEvent.click(screen.getByTestId("delivery-orders-load-error-retry"));
    expect(await screen.findByLabelText(S.shipping_also)).toBeInTheDocument();
    expect(screen.queryByTestId("delivery-orders-load-error")).toBeNull();
  });
  it("the rest of the card still saves while that read is failing", async () => {
    api.get.mockRejectedValue(new Error("network"));
    show(NATIONWIDE);
    await screen.findByTestId("delivery-orders-load-error");
    fireEvent.click(screen.getByTestId("delivery-sells-at-markets"));
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/producers/me", expect.objectContaining({ sells_at_markets: true })));
    expect(settingsPuts()).toEqual([]);
  });
  it("a server «no» is not a failed read: nothing is shown", async () => {
    api.get.mockRejectedValue({ response: { status: 403, data: { detail: "אין הרשאה" } } });
    show(NATIONWIDE);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    await Promise.resolve();
    expect(screen.queryByTestId("delivery-orders-load-error")).toBeNull();
  });

  it("sends every field the server requires", () => {
    const spec = JSON.parse(readFileSync(resolve(__dirname, "../../backend/openapi.json"), "utf8"));
    expect([...REQUIRED_SETTINGS].sort()).toEqual([...spec.components.schemas.ProducerOrderSettingsIn.required].sort());
  });
});

describe("delivery days beside the order hours", () => {
  const zones = [{ name: "השרון", cities: ["נתניה"], delivery_days: ["שלישי"] }, { name: "הגליל", cities: ["עכו"], delivery_days: ["רביעי"] }];
  it("a zone with hours of its own shows their days; a day with no hours is named", async () => {
    windows = [row(1), row(4, "השרון")];
    show({ ...NATIONWIDE, delivery_nationwide: false, delivery_areas: [{ city: "נתניה" }, { city: "עכו" }], delivery_zones: zones });
    expect(await screen.findByTestId("delivery-zone-0-hour-days")).toHaveTextContent("חמישי");
    expect(screen.queryByTestId("delivery-zone-0-day-שלישי")).toBeNull();
    expect(screen.getByTestId("delivery-zone-1-day-רביעי")).toBeInTheDocument();
    expect(screen.getByTestId("delivery-days-no-hours")).toHaveTextContent("ליום רביעי עוד לא קבעתם שעות משלוח");
  });
  it("the admin's card shows the hours' days too, with a link to the hours on that page", async () => {
    api.get.mockImplementation(async () => ({ data: {
      enabled: true, has_business_id_number: true, priced_products: 0, unpriced_products: 0, open_products: 0, windows: [row(4, "השרון")],
    } }));
    show({ ...NATIONWIDE, delivery_nationwide: false, delivery_areas: [{ city: "נתניה" }, { city: "עכו" }], delivery_zones: zones }, { saveUrl: "/admin/producers/x" });
    const line = await screen.findByTestId("delivery-zone-0-hour-days");
    expect(line).toHaveTextContent("חמישי");
    expect(line.querySelector("a")).toHaveAttribute("href", "#edit-orders");
    expect(screen.queryByTestId("delivery-parcel")).toBeNull();
  });
  it("says nothing when every day has hours, or when there are no delivery hours at all", () => {
    const form = { cities: ["חיפה"], days: { "חיפה": "שני" }, storedDays: {}, zones: [] };
    expect(daysWithNoHours(form, deliveryHourDays([row(1)]))).toEqual([]);
    expect(daysWithNoHours(form, deliveryHourDays([]))).toEqual([]);
    expect(daysWithNoHours(form, deliveryHourDays([row(2), row(3)]))).toEqual(["שני"]);
  });
  it("a city kept on several days: each one with no hours is named", () => {
    const form = { cities: ["חיפה"], days: { "חיפה": "שני" }, storedDays: { "חיפה": ["שני", "רביעי"] }, zones: [] };
    expect(daysWithNoHours(form, deliveryHourDays([row(1)]))).toEqual(["רביעי"]);
  });
});

describe("onePrice", () => {
  const page = (fee, nationwide = true) => pageTerms({ offersDelivery: true, nationwide, fee, freeAbove: "", dmax: "" });
  const parcel = (fee) => shippingForm({ shipping_enabled: true, shipping_fee_agorot: fee });
  it("no nationwide price written: the parcel keeps its own", () => {
    expect(onePrice(parcel(3500), parcel(3500), page(""), page(""))).toBe(false);
    expect(onePrice(parcel(3500), parcel(3500), page(35, false), page(35, false))).toBe(false);
  });
  it("nationwide ticked now at another price does not change a saved parcel", () => {
    expect(onePrice(parcel(5000), parcel(5000), page(30), page(30, false))).toBe(false);
  });
  it("free is a price like any other", () => {
    expect(onePrice(parcel(0), parcel(0), page(0), page(0))).toBe(true);
  });
});

describe("one place for the days and the notice (MEH-4821)", () => {
  const CITIES = { ...NATIONWIDE, delivery_nationwide: false, delivery_areas: [{ city: "חיפה" }, { city: "עכו", delivery_day: "חמישי", delivery_days: ["חמישי"] }] };
  const pagePut = () => api.put.mock.calls.filter(([url]) => url === "/producers/me").map(([, body]) => body).at(-1);
  const options = (city) => [...screen.getByTestId(`delivery-day-select-${city}`).options].map((o) => o.value);

  it("orders off: the days and the notice are edited here", async () => {
    stored = { ...SETTINGS, enabled: false };
    show(CITIES);
    await waitFor(() => expect(screen.getByRole("combobox", { name: D.order_lead_label })).toBeEnabled());
    expect(screen.getByTestId("delivery-day-select-חיפה")).toBeEnabled();
    expect(screen.queryByTestId("delivery-days-from-orders")).toBeNull();
    expect(options("חיפה")).toHaveLength(8);
  });

  it("parcel only, orders off: the notice is still edited here", async () => {
    stored = { ...SETTINGS, enabled: false, shipping_enabled: true, shipping_fee_agorot: 3500 };
    show(CITIES);
    await waitFor(() => expect(screen.getByRole("combobox", { name: D.order_lead_label })).toBeEnabled());
  });

  it("while the orders are being read, nothing they may own can be changed", () => {
    show(CITIES);
    expect(screen.getByRole("combobox", { name: D.order_lead_label })).toBeDisabled();
    expect(screen.getByTestId("delivery-day-select-חיפה")).toBeDisabled();
    expect(screen.getByTestId("delivery-bulk-day-select")).toBeDisabled();
  });

  it.each([["cities", CITIES], ["nationwide", NATIONWIDE]])("a zone's days are locked during that read too (%s)", (_, profile) => {
    show({ ...profile, delivery_zones: [{ name: "הגליל", cities: ["עכו"], delivery_days: ["שני"] }] });
    expect(screen.getByTestId("delivery-zone-0-day-שני")).toBeDisabled();
  });

  it("one delivery day, and a city kept on two: it stays a choice, both days shown", async () => {
    windows = [row(1)];
    show({ ...CITIES, delivery_areas: [{ city: "חיפה", delivery_day: "שני", delivery_days: ["שני", "רביעי"] }, { city: "עכו" }] });
    await screen.findByTestId("delivery-day-only-עכו");
    expect(options("חיפה")).toEqual(["", "שני", "רביעי"]);
    expect(screen.getByTestId("delivery-days-no-hours")).toHaveTextContent("רביעי");
  });

  it("a failed read keeps them locked, and a save leaves the notice alone", async () => {
    api.get.mockRejectedValue(new Error("network"));
    show({ ...CITIES, order_lead_days: 3 });
    await screen.findByTestId("delivery-orders-load-error");
    expect(screen.getByRole("combobox", { name: D.order_lead_label })).toBeDisabled();
    fireEvent.click(screen.getByTestId("delivery-sells-at-markets"));
    save();
    await waitFor(() => expect(pagePut()).toBeDefined());
    expect(pagePut()).not.toHaveProperty("order_lead_days");
  });

  it("orders on: the notice is read, with the way to change it, and is not saved from here", async () => {
    stored = { ...SETTINGS, lead_time_hours: 48 };
    show({ ...CITIES, order_lead_days: 2 });
    const lead = await screen.findByTestId("delivery-order-lead-set");
    expect(within(lead).getByRole("link")).toHaveAttribute("href", "/producer/dashboard/orders#order-settings");
    expect(screen.queryByRole("combobox", { name: D.order_lead_label })).toBeNull();
    fireEvent.click(screen.getByTestId("delivery-sells-at-markets"));
    save();
    await waitFor(() => expect(pagePut()).toBeDefined());
    expect(pagePut()).not.toHaveProperty("order_lead_days");
  });

  it("14 days on the page beside the week's ceiling of site orders stay 14", async () => {
    stored = { ...SETTINGS, lead_time_hours: 168 };
    show({ ...CITIES, order_lead_days: 14 });
    expect(await screen.findByTestId("delivery-order-lead-set")).toHaveTextContent("14");
  });

  it("orders on with no delivery hours yet: the days are still picked here", async () => {
    show(CITIES);
    await screen.findByTestId("delivery-order-lead-set");
    expect(options("חיפה")).toHaveLength(8);
    expect(screen.queryByTestId("delivery-days-from-orders")).toBeNull();
  });

  it("one delivery day: written, nothing to pick; a stored other day stays a choice and is named", async () => {
    windows = [row(1)];
    show(CITIES);
    expect(await screen.findByTestId("delivery-day-only-חיפה")).toHaveTextContent("שני");
    expect(screen.queryByTestId("delivery-day-select-חיפה")).toBeNull();
    expect(options("עכו")).toEqual(["", "שני", "חמישי"]);
    expect(screen.getByTestId("delivery-days-no-hours")).toBeInTheDocument();
  });

  it("several days: a city picks among them, and a narrower city survives a save", async () => {
    windows = [row(1), row(4)];
    show(CITIES);
    await screen.findByTestId("delivery-days-from-orders");
    expect(options("חיפה")).toEqual(["", "שני", "חמישי"]);
    expect(screen.getByTestId("delivery-day-select-חיפה").options[0]).toHaveTextContent(D.day_all_delivery);
    fireEvent.change(screen.getByTestId("delivery-day-select-חיפה"), { target: { value: "שני" } });
    save();
    await waitFor(() => expect(pagePut()).toBeDefined());
    expect(pagePut().delivery_areas.map((a) => a.delivery_days)).toEqual([["שני"], ["חמישי"]]);
  });

  it("a zone with no hours of its own picks among the shared days too", async () => {
    windows = [row(1), row(4)];
    show({ ...CITIES, delivery_zones: [{ name: "הגליל", cities: ["עכו"], delivery_days: [] }] });
    expect(await screen.findByTestId("delivery-zone-0-day-שני")).toBeInTheDocument();
    expect(screen.queryByTestId("delivery-zone-0-day-רביעי")).toBeNull();
    expect(screen.getByText(D.zone_days_all_hint)).toBeInTheDocument();
  });

  it("the admin's card still edits the notice: that page has no field for it", async () => {
    api.get.mockImplementation(async () => ({ data: {
      enabled: true, has_business_id_number: true, priced_products: 0, unpriced_products: 0, open_products: 0, windows: [row(1), row(4)],
    } }));
    show(CITIES, { saveUrl: "/admin/producers/x" });
    await screen.findByTestId("delivery-days-from-orders");
    expect(screen.getByRole("combobox", { name: D.order_lead_label })).toBeEnabled();
  });
});
