// MEH-4191 — the buyer picks a pickup point when the business has two or more.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children }) => <a href={href}>{children}</a>, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));

import api from "@/lib/api";
import OrderSheet, { forgetOrderDrafts } from "@/components/public/OrderSheet";
import { orderBody, pickupPlaces } from "@/lib/order-sheet";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const BREAD = "0a000000-0000-4000-8000-00000000000a";
const A = "1a000000-0000-4000-8000-00000000001a";
const B = "1b000000-0000-4000-8000-00000000001b";
const QUOTE = { subtotal_agorot: 2800, delivery_fee_agorot: 0, total_agorot: 2800, has_estimate: false };

const product = { id: BREAD, name: "חלה", image_url: null, price_min_agorot: 2800, price_max_agorot: 2800, price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false };
const slot = (start, over = {}) => ({ start, end: start.replace(/T(\d\d)/, (_, h) => `T${String(Number(h) + 1).padStart(2, "0")}`), fulfilment: "pickup", alcohol_ok: true, ...over });
const POINTS = [
  { id: A, label: "החנות", city: "רחובות", address: "הרצל 1" },
  { id: B, label: null, city: "נס ציונה", address: "ויצמן 5" },
];
const AT_08 = "2026-11-20T08:00:00Z";
const AT_10 = "2026-11-20T10:00:00Z";
const AT_12 = "2026-11-20T12:00:00Z";
const menu = (over = {}) => ({
  producer_id: PRODUCER,
  min_order_agorot: null,
  cancel_cutoff_hours: 12,
  lead_time_hours: 0,
  business_id_number: "512345678",
  products: [product],
  pickup_points: POINTS,
  slots: [slot(AT_08, { location_id: A }), slot(AT_10, { location_id: A }), slot(AT_08, { location_id: B }), slot(AT_12, { location_id: B })],
  ...over,
});

const pick = (testId, value) => fireEvent.click(screen.getByTestId(testId).querySelector(`[data-value="${value}"]`));
const options = (testId) => [...screen.getByTestId(testId).querySelectorAll("[role=radio]")].map((b) => b.getAttribute("data-value"));
const texts = (testId) => [...screen.getByTestId(testId).querySelectorAll("[role=radio]")].map((b) => b.textContent);

function renderSheet(m = menu()) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderSheet producer={{ id: PRODUCER }} menu={m} picks={{ [BREAD]: 1 }} onClose={() => {}} />
    </NextIntlClientProvider>,
  );
}

describe("pickupPlaces", () => {
  it("offers no choice with fewer than two points among the slots", () => {
    expect(pickupPlaces([], POINTS)).toEqual([]);
    expect(pickupPlaces([slot(AT_08)], POINTS)).toEqual([]);
    expect(pickupPlaces([slot(AT_08, { location_id: A }), slot(AT_10, { location_id: A })], POINTS)).toEqual([]);
  });

  it("names each point by its label (or address) and city, in the business's order", () => {
    const slots = [slot(AT_08, { location_id: B }), slot(AT_10, { location_id: A })];
    expect(pickupPlaces(slots, POINTS)).toEqual([
      { id: A, text: "החנות, רחובות" },
      { id: B, text: "ויצמן 5, נס ציונה" },
    ]);
  });

  it("leaves out a point that has no slot left", () => {
    const C = "1c000000-0000-4000-8000-00000000001c";
    const slots = [slot(AT_08, { location_id: A }), slot(AT_10, { location_id: B })];
    expect(pickupPlaces(slots, [...POINTS, { id: C, label: "שוק", city: "יבנה", address: null }]).map((p) => p.id)).toEqual([A, B]);
  });

  it("does not repeat a city that is already the name", () => {
    expect(pickupPlaces([slot(AT_08, { location_id: A }), slot(AT_10, { location_id: B })], [POINTS[0], { id: B, label: null, address: null, city: "יבנה" }])[1].text).toBe("יבנה");
  });
});

describe("pickupPlaces names", () => {
  it("tells apart two points that read the same by their street", () => {
    const twins = [{ id: A, label: "החנות", city: "רחובות", address: "הרצל 1" }, { id: B, label: "החנות", city: "רחובות", address: "ויצמן 5" }];
    expect(pickupPlaces([slot(AT_08, { location_id: A }), slot(AT_10, { location_id: B })], twins).map((p) => p.text)).toEqual(["החנות, רחובות (הרצל 1)", "החנות, רחובות (ויצמן 5)"]);
  });
});

describe("orderBody pickup point", () => {
  const base = { producerId: PRODUCER, picks: { [BREAD]: 1 }, slotStart: AT_08, name: "דנה", phone: "050", code: "", city: "", address: "", note: "", ageDeclared: false, key: "k" };
  it("sends the picked point with a pickup, never with a delivery or without one", () => {
    expect(orderBody({ ...base, fulfilment: "pickup", pickupLocationId: A })).toMatchObject({ pickup_location_id: A });
    expect(orderBody({ ...base, fulfilment: "pickup" })).not.toHaveProperty("pickup_location_id");
    expect(orderBody({ ...base, fulfilment: "delivery", pickupLocationId: A })).not.toHaveProperty("pickup_location_id");
  });
});

describe("OrderSheet with pickup points", () => {
  beforeEach(() => {
    vi.mocked(api.post).mockReset();
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    forgetOrderDrafts();
  });

  it("asks for the point first, and shows no time until one is picked", () => {
    renderSheet();
    expect(screen.getByTestId("order-sheet-place").getAttribute("aria-label")).toBe("מאיפה לאסוף?");
    expect(texts("order-sheet-place")).toEqual(["החנות, רחובות", "ויצמן 5, נס ציונה"]);
    expect(screen.queryByTestId("order-sheet-slot")).toBeNull();
    expect(screen.getByTestId("order-sheet-send-hint").textContent).toBe("בחרו נקודת איסוף כדי לשלוח את הבקשה.");
    expect(screen.getByTestId("order-sheet-send").disabled).toBe(true);
  });

  it("shows only the picked point's times, and clears the time when the point changes", () => {
    renderSheet();
    pick("order-sheet-place", A);
    expect(options("order-sheet-slot")).toEqual([AT_08, AT_10]);
    pick("order-sheet-slot", AT_08);
    expect(screen.getByTestId("order-sheet-slot").querySelector(`[data-value="${AT_08}"]`).getAttribute("aria-checked")).toBe("true");
    pick("order-sheet-place", B);
    expect(options("order-sheet-slot")).toEqual([AT_08, AT_12]);
    // Same hour at the other point: still not picked for her.
    expect(screen.getByTestId("order-sheet-slot").querySelectorAll("[role=radio]")).toHaveLength(2);
    expect(screen.getByTestId("order-sheet-slot").querySelector("[aria-checked=true]")).toBeNull();
    expect(screen.getByTestId("order-sheet-send-hint").textContent).toBe("בחרו מועד כדי לשלוח את הבקשה.");
  });

  it("sends the picked point with the order", async () => {
    vi.mocked(api.post).mockImplementation(async (url) => {
      if (url === "/product-orders/quote") return { data: QUOTE };
      if (url === "/product-orders/phone-code") return { data: {} };
      return { data: { id: "0c000000-0000-4000-8000-00000000000c", status_token: "t".repeat(43) } };
    });
    renderSheet();
    pick("order-sheet-place", B);
    pick("order-sheet-slot", AT_08);
    fireEvent.change(screen.getByTestId("order-sheet-name"), { target: { value: "דנה לוי" } });
    fireEvent.change(screen.getByTestId("order-sheet-phone"), { target: { value: "0501234567" } });
    fireEvent.click(screen.getByTestId("order-sheet-send-code"));
    fireEvent.change(await screen.findByTestId("order-sheet-code"), { target: { value: "123456" } });
    await waitFor(() => expect(screen.getByTestId("order-sheet-send")).toBeEnabled());
    fireEvent.submit(screen.getByTestId("order-sheet"));
    await waitFor(() => expect(vi.mocked(api.post).mock.calls.some(([url]) => url === "/product-orders")).toBe(true));
    const sent = vi.mocked(api.post).mock.calls.find(([url]) => url === "/product-orders")[1];
    expect(sent).toMatchObject({ slot_start: AT_08, pickup_location_id: B, fulfilment: "pickup" });
  });

  it("keeps the picked point when the sheet is closed and opened again", () => {
    const first = renderSheet();
    pick("order-sheet-place", B);
    first.unmount();
    renderSheet();
    expect(screen.getByTestId("order-sheet-place").querySelector(`[data-value="${B}"]`).getAttribute("aria-checked")).toBe("true");
    expect(options("order-sheet-slot")).toEqual([AT_08, AT_12]);
  });

  it("drops a kept point that is no longer offered", () => {
    const C = "1c000000-0000-4000-8000-00000000001c";
    const first = renderSheet();
    pick("order-sheet-place", B);
    first.unmount();
    renderSheet(menu({ pickup_points: [...POINTS, { id: C, label: "שוק", city: "יבנה", address: null }], slots: [slot(AT_08, { location_id: A }), slot(AT_10, { location_id: C })] }));
    expect(screen.getByTestId("order-sheet-place").querySelector("[aria-checked=true]")).toBeNull();
    expect(screen.queryByTestId("order-sheet-slot")).toBeNull();
  });

  it("is unchanged with one point: no point row, the times at once", () => {
    renderSheet(menu({ slots: [slot(AT_08, { location_id: A }), slot(AT_10, { location_id: A })] }));
    expect(screen.queryByTestId("order-sheet-place")).toBeNull();
    expect(options("order-sheet-slot")).toEqual([AT_08, AT_10]);
  });

  it("shows the times when the menu names no points", () => {
    renderSheet(menu({ pickup_points: undefined }));
    expect(screen.queryByTestId("order-sheet-place")).toBeNull();
    expect(screen.getByTestId("order-sheet-slot")).toBeTruthy();
  });

  it("is unchanged with no points at all", () => {
    renderSheet(menu({ pickup_points: [], slots: [slot(AT_08), slot(AT_10)] }));
    expect(screen.queryByTestId("order-sheet-place")).toBeNull();
    expect(options("order-sheet-slot")).toEqual([AT_08, AT_10]);
  });

  it("asks no point for a delivery", () => {
    renderSheet(menu({ slots: [...menu().slots, slot("2026-11-21T08:00:00Z", { fulfilment: "delivery" })] }));
    pick("order-sheet-fulfilment", "delivery");
    expect(screen.queryByTestId("order-sheet-place")).toBeNull();
    expect(options("order-sheet-slot")).toEqual(["2026-11-21T08:00:00Z"]);
  });
});
