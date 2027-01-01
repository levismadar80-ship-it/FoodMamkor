// MEH-4207 — a delivery is offered only at hours that reach the buyer's city.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

vi.mock("@/i18n/navigation", async () => ({ Link: (await import("next/link")).default, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), get: (url) => url === "/cities" ? Promise.resolve({ data: [] }) : Promise.reject(new Error("offline")) } }));

import api from "@/lib/api";
import OrderSheet, { forgetOrderDrafts } from "@/components/public/OrderSheet";
import { PreviewModeProvider } from "@/lib/preview-mode";
import { cityMatchKey } from "@/lib/city-key";
import { cityDays, deliverySlotsForCity, deliveryVariesByCity } from "@/lib/order-delivery-days";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const BREAD = "0a000000-0000-4000-8000-00000000000a";
const QUOTE = { subtotal_agorot: 2800, delivery_fee_agorot: 2000, total_agorot: 4800, has_estimate: false };
const product = { id: BREAD, name: "חלה", image_url: null, price_min_agorot: 2800, price_max_agorot: 2800, price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false };

// Friday 20/11 and Sunday 22/11, 10:00 and 18:00 Israel time.
const FRI_10 = "2026-11-20T08:00:00Z";
const FRI_18 = "2026-11-20T16:00:00Z";
const SUN_10 = "2026-11-22T08:00:00Z";
const slot = (start, zone = null) => ({ start, end: start, fulfilment: "delivery", alcohol_ok: true, zone_name: zone });
const SLOTS = [slot(FRI_10), slot(FRI_18, "השרון"), slot(SUN_10)];
const AREAS = [
  { city: "נתניה", zone_name: "השרון", delivery_days: [] },
  { city: "חדרה", zone_name: null, delivery_days: ["ראשון"] },
  { city: "עפולה", zone_name: null, delivery_days: [] },
];

describe("deliverySlotsForCity", () => {
  it("gives a city in a zone with hours of its own only those hours", () => {
    expect(deliverySlotsForCity(SLOTS, AREAS, "נתניה").map((s) => s.start)).toEqual([FRI_18]);
  });

  it("gives a city with delivery days the shared hours on those days only", () => {
    expect(deliverySlotsForCity(SLOTS, AREAS, "חדרה").map((s) => s.start)).toEqual([SUN_10]);
  });

  it("gives a city with no days, or no area, every shared hour and no zone hour", () => {
    expect(deliverySlotsForCity(SLOTS, AREAS, "עפולה").map((s) => s.start)).toEqual([FRI_10, SUN_10]);
    expect(deliverySlotsForCity(SLOTS, AREAS, "אילת").map((s) => s.start)).toEqual([FRI_10, SUN_10]);
  });

  it("keeps pickup slots whatever the city", () => {
    const pickup = { ...slot(FRI_10), fulfilment: "pickup" };
    expect(deliverySlotsForCity([pickup], AREAS, "נתניה")).toEqual([pickup]);
  });

  it("reads the city by its canonical name", () => {
    expect(cityDays(AREAS, "  חדרה ").days).toEqual(new Set([0]));
  });

  it("matches a city the way the server does: «קרית», dashes, aliases", () => {
    expect(cityMatchKey("קרית גת")).toBe(cityMatchKey("קריית גת"));
    expect(cityMatchKey("תל אביב")).toBe(cityMatchKey("תל אביב-יפו"));
    expect(cityMatchKey("חדרה")).not.toBe(cityMatchKey("נתניה"));
    expect(cityDays([{ city: "קריית גת", zone_name: null, delivery_days: ["ראשון"] }], "קרית גת").days).toEqual(new Set([0]));
  });

  it("asks the city first only when the city changes what can be picked", () => {
    const one = (more) => [{ city: "עפולה", zone_name: null, delivery_days: [], ...more }];
    expect(deliveryVariesByCity(AREAS, SLOTS)).toBe(true);
    expect(deliveryVariesByCity(one(), SLOTS)).toBe(false);
    expect(deliveryVariesByCity(null, SLOTS)).toBe(false);
    expect(deliveryVariesByCity(one({ delivery_days: ["ראשון"] }), SLOTS)).toBe(true);
    // MEH-4821: the page names the days of the shared hours for every city.
    expect(deliveryVariesByCity(one({ delivery_days: ["ראשון", "שישי"] }), SLOTS)).toBe(false);
    expect(deliveryVariesByCity(one({ order_cutoff_day: "חמישי", order_cutoff_time: "12:00" }), SLOTS)).toBe(true);
  });
});

const menu = () => ({
  producer_id: PRODUCER, min_order_agorot: null, cancel_cutoff_hours: 12, lead_time_hours: 0,
  business_id_number: "512345679", products: [product], pickup_points: [], slots: SLOTS,
});
const options = () => [...screen.getByTestId("order-sheet-slot").querySelectorAll("[role=radio]")].map((b) => b.getAttribute("data-value"));

function renderSheet(areas = AREAS, manual = false) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <PreviewModeProvider manualOrder={manual}>
        <OrderSheet producer={{ id: PRODUCER, delivery_areas: areas }} menu={menu()} picks={{ [BREAD]: 1 }} onClose={() => {}} />
      </PreviewModeProvider>
    </NextIntlClientProvider>,
  );
}
const typeCity = (city) => fireEvent.change(screen.getByTestId("order-sheet-city"), { target: { value: city } });

describe("OrderSheet delivery by city", () => {
  beforeEach(() => {
    vi.mocked(api.post).mockReset();
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    forgetOrderDrafts();
  });

  it("asks the city before showing any time", () => {
    renderSheet();
    expect(screen.getByTestId("order-sheet-city-first").textContent).toBe(he.producer.detail.order_sheet.city_first);
    expect(screen.queryByTestId("order-sheet-slot")).toBeNull();
  });

  it("then shows only the hours that reach that city", () => {
    renderSheet();
    typeCity("נתניה");
    expect(options()).toEqual([FRI_18]);
    typeCity("חדרה");
    expect(options()).toEqual([SUN_10]);
  });

  it("says so when no hour reaches the city", () => {
    renderSheet([{ city: "חדרה", zone_name: null, delivery_days: ["שלישי"] }]);
    typeCity("חדרה");
    expect(screen.getByTestId("order-sheet-no-city-slots").textContent).toBe(he.producer.detail.order_sheet.no_city_slots);
    expect(screen.queryByTestId("order-sheet-slot")).toBeNull();
  });

  it("shows every hour at once when the city changes nothing", () => {
    renderSheet([{ city: "עפולה", zone_name: null, delivery_days: [] }]);
    expect(screen.queryByTestId("order-sheet-city-first")).toBeNull();
    // The first day's hours: the shared 10:00, not the zone's 18:00.
    expect(options()).toEqual([FRI_10]);
  });

  it("lets the business adding an order pick any hour, whatever the city", () => {
    renderSheet([{ city: "חדרה", zone_name: null, delivery_days: ["שלישי"] }], true);
    expect(screen.queryByTestId("order-sheet-city-first")).toBeNull();
    typeCity("חדרה");
    expect(screen.queryByTestId("order-sheet-no-city-slots")).toBeNull();
    expect(options()).toEqual([FRI_10, FRI_18]);
  });
});
