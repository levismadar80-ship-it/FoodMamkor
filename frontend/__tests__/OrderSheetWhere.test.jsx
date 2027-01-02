/**
 * MEH-4231 — the order sheet says where she gets the order.
 *
 * The matrix: pickup with 0 points (the business's own place) / 1 point (that
 * point) / 2 points (no line: she picks, «מאיפה לאסוף?») · a delivery city the
 * business does not serve: the served cities (none / a few / more than the
 * cap) and a way back to pickup (offered / not offered) · the grey hint names
 * the city before the time. Rendered with the real he.json.
 *
 * Discrimination: the line drawn with two points → the 2-point case sees it;
 * the cities shown for any refusal → the «minimum» case sees them; the hint in
 * its old order → the city-first case reads «בחרו מועד».
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

vi.mock("@/i18n/navigation", async () => ({ Link: (await import("next/link")).default, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), get: (url) => url === "/cities" ? Promise.resolve({ data: [] }) : Promise.reject(new Error("offline")) } }));

import api from "@/lib/api";
import OrderSheet, { forgetOrderDrafts } from "@/components/public/OrderSheet";
import { onlyPickupPlace, servedCities, SERVED_CITIES_SHOWN } from "@/lib/order-sheet";

const S = he.producer.detail.order_sheet;
const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const BREAD = "0a000000-0000-4000-8000-00000000000a";
const P1 = "1a000000-0000-4000-8000-000000000001";
const P2 = "1a000000-0000-4000-8000-000000000002";
const QUOTE = { subtotal_agorot: 2800, delivery_fee_agorot: 2000, total_agorot: 4800, has_estimate: false };
const product = { id: BREAD, name: "חלה", image_url: null, price_min_agorot: 2800, price_max_agorot: 2800, price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false };
const FRI_10 = "2026-11-20T08:00:00Z";
const SUN_10 = "2026-11-22T08:00:00Z";
const pickup = (start, location_id = null) => ({ start, end: start, fulfilment: "pickup", alcohol_ok: true, location_id, zone_name: null });
const delivery = (start) => ({ start, end: start, fulfilment: "delivery", alcohol_ok: true, location_id: null, zone_name: null });
const POINTS = [
  { id: P1, label: "גינת השכונה", city: "גבעתיים", address: "כצנלסון 5" },
  { id: P2, label: "הדוכן בשוק", city: "תל אביב-יפו", address: "לוינסקי 40" },
];
const HOME = [{ kind: "shop", label: null, city: "רחובות", is_primary: true }];

function renderSheet({ slots, points = [], locations = HOME, areas = [] }) {
  const menu = { producer_id: PRODUCER, min_order_agorot: null, cancel_cutoff_hours: 12, lead_time_hours: 0, business_id_number: "512345679", products: [product], pickup_points: points, slots };
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderSheet producer={{ id: PRODUCER, locations, delivery_areas: areas }} menu={menu} picks={{ [BREAD]: 1 }} onClose={() => {}} />
    </NextIntlClientProvider>,
  );
}
const typeCity = (city) => fireEvent.change(screen.getByTestId("order-sheet-city"), { target: { value: city } });
const refuse = (code, message) => ({ response: { status: 409, data: { detail: code ? { code, message, params: {} } : message } } });

// MEH-4431: the sheet starts its city field from the city saved on the site
// (localStorage `user_city`), so the «saved city» case left «חדרה» filled in
// for every case after it. Each case starts with nothing saved; the case that
// needs a saved city writes it itself.
beforeEach(() => {
  localStorage.clear();
});

describe("onlyPickupPlace / servedCities", () => {
  it("names the one point the slots belong to, the city once", () => {
    expect(onlyPickupPlace([pickup(FRI_10, P1)], { points: POINTS, locations: HOME })).toBe("גינת השכונה, גבעתיים");
    expect(onlyPickupPlace([pickup(FRI_10, P1)], { points: [{ id: P1, label: null, city: "גבעתיים", address: null }], locations: HOME })).toBe("גבעתיים");
  });

  it("with no point, the business's primary location; with two, nothing", () => {
    expect(onlyPickupPlace([pickup(FRI_10)], { points: [], locations: HOME })).toBe("רחובות");
    expect(onlyPickupPlace([pickup(FRI_10)], { points: [], locations: [] })).toBeNull();
    expect(onlyPickupPlace([pickup(FRI_10, P1), pickup(SUN_10, P2)], { points: POINTS, locations: HOME })).toBeNull();
  });

  it("lists each served city once, in the business's order", () => {
    expect(servedCities([{ city: "חדרה" }, { city: " נתניה " }, { city: "חדרה" }, { city: "" }, null])).toEqual(["חדרה", "נתניה"]);
    expect(servedCities(undefined)).toEqual([]);
  });
});

describe("OrderSheet: where she picks up", () => {
  beforeEach(() => {
    vi.mocked(api.post).mockReset();
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    forgetOrderDrafts();
  });

  it("no pickup point: the line names the business's own place", () => {
    renderSheet({ slots: [pickup(FRI_10)] });
    expect(screen.getByTestId("order-sheet-pickup-place").textContent).toBe(S.pickup_place.replace("{place}", "רחובות"));
  });

  it("one pickup point: the line names it", () => {
    renderSheet({ slots: [pickup(FRI_10, P1)], points: POINTS });
    expect(screen.getByTestId("order-sheet-pickup-place").textContent).toBe(S.pickup_place.replace("{place}", "גינת השכונה, גבעתיים"));
  });

  it("two pickup points: no line, she picks among them", () => {
    renderSheet({ slots: [pickup(FRI_10, P1), pickup(SUN_10, P2)], points: POINTS });
    expect(screen.queryByTestId("order-sheet-pickup-place")).toBeNull();
    expect(screen.getByText(S.where)).toBeTruthy();
  });

  it("a delivery: no pickup line", () => {
    renderSheet({ slots: [delivery(FRI_10)] });
    expect(screen.queryByTestId("order-sheet-pickup-place")).toBeNull();
  });
});

describe("OrderSheet: the city she saved on the site", () => {
  beforeEach(() => {
    vi.mocked(api.post).mockReset();
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    forgetOrderDrafts();
    localStorage.clear();
  });

  it("starts the city field with her saved city", () => {
    localStorage.setItem("user_city", "חדרה");
    renderSheet({ slots: [delivery(FRI_10)] });
    expect(screen.getByTestId("order-sheet-city").value).toBe("חדרה");
    expect(screen.queryByTestId("order-sheet-needs-city")).toBeNull();
  });

  it("no saved city: the field starts empty", () => {
    renderSheet({ slots: [delivery(FRI_10)] });
    expect(screen.getByTestId("order-sheet-city").value).toBe("");
  });
});

describe("OrderSheet: a city the business does not deliver to", () => {
  beforeEach(() => {
    vi.mocked(api.post).mockReset();
    forgetOrderDrafts();
  });

  it("lists the served cities and offers pickup; the tap switches to pickup", async () => {
    vi.mocked(api.post).mockRejectedValue(refuse("city_not_served", "בית העסק לא עושה משלוחים לעיר הזאת"));
    renderSheet({ slots: [pickup(FRI_10), delivery(FRI_10)], areas: [{ city: "חדרה" }, { city: "נתניה" }] });
    fireEvent.click(screen.getByRole("radio", { name: S.delivery }));
    typeCity("אילת");
    expect((await screen.findByTestId("order-sheet-served-cities", {}, { timeout: 2000 })).textContent).toBe(S.served_cities.replace("{cities}", "חדרה, נתניה"));
    // In place of times that cannot reach her: no time to pick.
    expect(screen.queryByTestId("order-sheet-slot")).toBeNull();
    fireEvent.click(screen.getByTestId("order-sheet-to-pickup"));
    expect(screen.getByRole("radio", { name: S.pickup }).getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByTestId("order-sheet-no-delivery-help")).toBeNull();
    // The delivery refusal does not follow her to pickup.
    expect(screen.queryByText("בית העסק לא עושה משלוחים לעיר הזאת")).toBeNull();
  });

  it("a new city drops the old refusal at once, before its own answer", async () => {
    vi.mocked(api.post).mockRejectedValueOnce(refuse("city_not_served", "בית העסק לא עושה משלוחים לעיר הזאת"));
    vi.mocked(api.post).mockReturnValue(new Promise(() => {}));
    renderSheet({ slots: [delivery(FRI_10)], areas: [{ city: "חדרה" }] });
    typeCity("אילת");
    await screen.findByTestId("order-sheet-city-refused", {}, { timeout: 2000 });
    typeCity("חדרה");
    expect(screen.queryByTestId("order-sheet-city-refused")).toBeNull();
    expect(screen.getByTestId("order-sheet-slot")).toBeTruthy();
  });

  it("more cities than the cap: the first ones and «ועוד N»; no pickup offered: no button", async () => {
    const cities = Array.from({ length: SERVED_CITIES_SHOWN + 3 }, (_, i) => ({ city: `עיר ${i + 1}` }));
    vi.mocked(api.post).mockRejectedValue(refuse("city_not_served", "בית העסק לא עושה משלוחים לעיר הזאת"));
    renderSheet({ slots: [delivery(FRI_10)], areas: cities });
    typeCity("אילת");
    const line = (await screen.findByTestId("order-sheet-served-cities", {}, { timeout: 2000 })).textContent;
    expect(line).toContain(`עיר ${SERVED_CITIES_SHOWN}`);
    expect(line).not.toContain(`עיר ${SERVED_CITIES_SHOWN + 1},`);
    expect(line).toMatch(/ועוד 3$/);
    expect(screen.queryByTestId("order-sheet-to-pickup")).toBeNull();
  });

  it("Refs MEH-4467: the city is picked from the list, in the spelling the list holds", async () => {
    vi.mocked(api.post).mockReturnValue(new Promise(() => {}));
    renderSheet({ slots: [delivery(FRI_10)], areas: [{ city: "הרצליה" }] });
    typeCity("הרצלי");
    fireEvent.focus(screen.getByTestId("order-sheet-city"));
    fireEvent.mouseDown(await screen.findByRole("option", { name: "הרצליה" }));
    expect(screen.getByTestId("order-sheet-city")).toHaveValue("הרצליה");
    await waitFor(() => expect(vi.mocked(api.post).mock.calls.at(-1)?.[1]?.delivery_city).toBe("הרצליה"), { timeout: 2000 });
  });

  it("Refs MEH-4467: a town in no list: the reason, the served cities, and gone with the next town", async () => {
    vi.mocked(api.post).mockRejectedValueOnce(refuse("city_unknown", he.error.api.city_unknown));
    vi.mocked(api.post).mockReturnValue(new Promise(() => {}));
    renderSheet({ slots: [delivery(FRI_10)], areas: [{ city: "חדרה" }] });
    typeCity("אטלנטיס");
    expect((await screen.findByTestId("order-sheet-city-refused", {}, { timeout: 2000 })).textContent).toContain(he.error.api.city_unknown);
    expect(screen.getByTestId("order-sheet-served-cities").textContent).toContain("חדרה");
    typeCity("חדרה");
    expect(screen.queryByTestId("order-sheet-city-refused")).toBeNull();
  });

  it("another refusal (the minimum) shows its message and no city list", async () => {
    vi.mocked(api.post).mockRejectedValue(refuse(null, "המינימום להזמנה במשלוח הוא 100 ₪."));
    renderSheet({ slots: [pickup(FRI_10), delivery(FRI_10)], areas: [{ city: "חדרה" }] });
    fireEvent.click(screen.getByRole("radio", { name: S.delivery }));
    typeCity("חדרה");
    expect(await screen.findByText(/המינימום להזמנה במשלוח/, {}, { timeout: 2000 })).toBeTruthy();
    expect(screen.queryByTestId("order-sheet-no-delivery-help")).toBeNull();
  });
});

describe("OrderSheet: the grey hint under the send button", () => {
  beforeEach(() => {
    vi.mocked(api.post).mockReset();
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    forgetOrderDrafts();
  });

  it("asks for the city, not a time, while the times wait for the city", () => {
    renderSheet({ slots: [delivery(FRI_10)], areas: [{ city: "חדרה", zone_name: null, delivery_days: ["ראשון"] }] });
    expect(screen.getByTestId("order-sheet-city-first")).toBeTruthy();
    expect(screen.getByTestId("order-sheet-needs-city").textContent).toBe(S.needs_city);
    expect(screen.queryByTestId("order-sheet-send-hint")).toBeNull();
  });

  it("says nothing more when the sheet already says no hour reaches the city, and offers pickup", () => {
    renderSheet({ slots: [pickup(FRI_10), delivery(FRI_10)], areas: [{ city: "חדרה", zone_name: null, delivery_days: ["שלישי"] }] });
    fireEvent.click(screen.getByRole("radio", { name: S.delivery }));
    typeCity("חדרה");
    expect(screen.getByTestId("order-sheet-no-city-slots")).toBeTruthy();
    expect(screen.queryByTestId("order-sheet-send-hint")).toBeNull();
    expect(screen.getByTestId("order-sheet-to-pickup")).toBeTruthy();
  });
});
