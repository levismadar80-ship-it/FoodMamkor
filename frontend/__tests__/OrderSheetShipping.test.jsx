// MEH-4293 — «משלוח לכל הארץ»: the buyer's sheet, the owner's settings body,
// and the order status wording for a parcel.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

vi.mock("@/i18n/navigation", async () => ({ Link: (await import("next/link")).default, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), get: (url) => url === "/cities" ? Promise.resolve({ data: [] }) : Promise.reject(new Error("offline")) } }));

import api from "@/lib/api";
import OrderSheet, { forgetOrderDrafts } from "@/components/public/OrderSheet";
import { orderBody, withShippable } from "@/lib/order-sheet";
import { progressSteps, statusView } from "@/lib/buyer-order";
import { shippingBody } from "@/lib/order-delivery-terms";
import { splitKey } from "@/lib/product-variants";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const OIL = "0a000000-0000-4000-8000-00000000000a";
const CHEESE = "0b000000-0000-4000-8000-00000000000b";
const QUOTE = { subtotal_agorot: 9000, delivery_fee_agorot: 3500, total_agorot: 12500, has_estimate: false };

const product = (id, name, ships) => ({ id, name, image_url: null, price_min_agorot: 9000, price_max_agorot: 9000, price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false, ships });
// Sunday and Monday dispatch days (08:00–20:00 Israel), and one pickup hour.
const SUN = "2026-12-20T06:00:00Z";
const MON = "2026-12-21T06:00:00Z";
const PICKUP = "2026-12-20T08:00:00Z";
const day = (start) => ({ start, end: start.replace("T06", "T18"), fulfilment: "shipping", alcohol_ok: false });
const menu = (over = {}) => ({
  producer_id: PRODUCER,
  min_order_agorot: null,
  cancel_cutoff_hours: 12,
  lead_time_hours: 0,
  business_id_number: "512345679",
  products: [product(OIL, "שמן זית", true), product(CHEESE, "גבינה רכה", false)],
  slots: [{ start: PICKUP, end: "2026-12-20T09:00:00Z", fulfilment: "pickup", alcohol_ok: true }, day(MON), day(SUN)],
  shipping: { fee_agorot: 3500, free_above_agorot: 20000, transit_days: 3 },
  ...over,
});
const choices = () => within(screen.getByTestId("order-sheet-fulfilment"));
const ways = () => choices().getAllByRole("radio").map((b) => b.getAttribute("data-value"));

function renderSheet(picks, m = menu()) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderSheet producer={{ id: PRODUCER }} menu={m} picks={picks} onClose={() => {}} />
    </NextIntlClientProvider>,
  );
}

describe("withShippable", () => {
  const byId = new Map([[OIL, { ships: true }], [CHEESE, { ships: false }]]);
  it("keeps shipping only when every product in the cart ships", () => {
    expect(withShippable(["pickup", "shipping"], { picks: { [OIL]: 2 }, byId, split: splitKey })).toEqual(["pickup", "shipping"]);
    expect(withShippable(["pickup", "shipping"], { picks: { [OIL]: 2, [CHEESE]: 1 }, byId, split: splitKey })).toEqual(["pickup"]);
  });
});

describe("orderBody for a parcel", () => {
  it("sends the city and the address, as a delivery does", () => {
    const body = orderBody({ producerId: PRODUCER, picks: { [OIL]: 1 }, fulfilment: "shipping", slotStart: SUN, name: "דנה", phone: "050", code: "", city: "אילת", address: "הדקל 4", note: "", ageDeclared: false, key: "k", pickupLocationId: "x" });
    expect(body).toMatchObject({ fulfilment: "shipping", delivery_city: "אילת", delivery_address: "הדקל 4" });
    expect(body).not.toHaveProperty("pickup_location_id");
  });
});

describe("OrderSheet with nationwide shipping", () => {
  beforeEach(() => {
    vi.mocked(api.post).mockReset();
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    forgetOrderDrafts();
  });

  it("offers it only when every product in the cart ships", () => {
    renderSheet({ [OIL]: 1 });
    expect(ways()).toEqual(["pickup", "shipping"]);
    expect(screen.getByTestId("order-sheet-fulfilment").textContent).toContain("משלוח לכל הארץ");
  });

  it("is not offered with a product that does not ship", () => {
    renderSheet({ [OIL]: 1, [CHEESE]: 1 });
    expect(screen.queryByTestId("order-sheet-fulfilment")).toBeNull(); // pickup alone: no choice to show
    expect(screen.queryByTestId("order-sheet-shipping-day")).toBeNull();
  });

  it("picks the first dispatch day for her, asks the address, and shows no hours", () => {
    renderSheet({ [OIL]: 1 });
    fireEvent.click(choices().getByRole("radio", { name: /משלוח לכל הארץ/ }));
    expect(screen.getByTestId("order-sheet-city")).toBeTruthy();
    expect(screen.getByTestId("order-sheet-address")).toBeTruthy();
    expect(screen.queryByTestId("order-sheet-slot")).toBeNull();
    const line = screen.getByTestId("order-sheet-shipping-day").textContent;
    expect(line).toMatch(/^החבילה יוצאת ב.*20/);
    expect(line).toContain("מגיעה בדרך כלל תוך 3 ימי עסקים.");
  });

  it("sends the parcel on the first dispatch day with her address", async () => {
    vi.mocked(api.post).mockImplementation(async (url) => {
      if (url === "/product-orders/quote") return { data: QUOTE };
      if (url === "/product-orders/phone-code") return { data: {} };
      return { data: { id: "0c000000-0000-4000-8000-00000000000c", status_token: "t".repeat(43) } };
    });
    renderSheet({ [OIL]: 1 });
    fireEvent.click(choices().getByRole("radio", { name: /משלוח לכל הארץ/ }));
    fireEvent.change(screen.getByTestId("order-sheet-city"), { target: { value: "אילת" } });
    fireEvent.change(screen.getByTestId("order-sheet-address"), { target: { value: "הדקל 4" } });
    fireEvent.change(screen.getByTestId("order-sheet-name"), { target: { value: "דנה לוי" } });
    fireEvent.change(screen.getByTestId("order-sheet-phone"), { target: { value: "0501234567" } });
    fireEvent.click(screen.getByTestId("order-sheet-send-code"));
    fireEvent.change(await screen.findByTestId("order-sheet-code"), { target: { value: "123456" } });
    await waitFor(() => expect(screen.getByTestId("order-sheet-send").disabled).toBe(false));
    fireEvent.submit(screen.getByTestId("order-sheet"));
    await waitFor(() => expect(vi.mocked(api.post).mock.calls.some(([url]) => url === "/product-orders")).toBe(true));
    const sent = vi.mocked(api.post).mock.calls.find(([url]) => url === "/product-orders")[1];
    expect(sent).toMatchObject({ fulfilment: "shipping", slot_start: SUN, delivery_city: "אילת", delivery_address: "הדקל 4" });
    expect(sent).not.toHaveProperty("repeat_weekly");
  });
});

describe("shippingBody (the owner's settings)", () => {
  it("needs a fee while shipping is on, and takes 0 as free", () => {
    expect(shippingBody({ shipping_enabled: true, shippingFee: "", shippingFreeAbove: "" })).toEqual({ problem: "shipping_fee_required" });
    expect(shippingBody({ shipping_enabled: true, shippingFee: "0", shippingFreeAbove: "", shipping_transit_days: 2 }).body).toEqual({
      shipping_enabled: true, shipping_fee_agorot: 0, shipping_free_above_agorot: null, shipping_transit_days: 2,
    });
  });

  it("off sends only the switch, so the server keeps the numbers; on refuses a free-above of 0 or words", () => {
    expect(shippingBody({ shipping_enabled: false, shippingFee: "35", shippingFreeAbove: "200" }).body).toEqual({ shipping_enabled: false });
    expect(shippingBody({ shipping_enabled: true, shippingFee: "35", shippingFreeAbove: "0" })).toEqual({ problem: "bad_amount" });
    expect(shippingBody({ shipping_enabled: true, shippingFee: "שלושים", shippingFreeAbove: "" })).toEqual({ problem: "bad_amount" });
  });
});

describe("a parcel on the status page", () => {
  it("skips «מוכנה» and words the day as a dispatch day", () => {
    expect(progressSteps("shipping")).not.toContain("ready");
    expect(progressSteps("pickup")).toContain("ready");
    expect(statusView({ status: "confirmed", fulfilment: "shipping" }).when).toBe("when_shipping");
    expect(statusView({ status: "pending", fulfilment: "shipping", delivery_city: "אילת" })).toMatchObject({ requested: "requested_shipping", requestedWhere: "אילת" });
  });
});
