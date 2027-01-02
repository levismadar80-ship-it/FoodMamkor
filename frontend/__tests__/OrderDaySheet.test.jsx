// MEH-4201 — the day sheet: one order day, by place, the deliveries in
// driving order, from the orders tab's «מה להכין».
import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

const replace = vi.fn();
let search = "d=2026-12-04";
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  Link: ({ children, href, ...rest }) => <a href={String(href)} {...rest}>{children}</a>,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(search) }));
vi.mock("@/lib/use-israel-today", () => ({ default: () => "2026-12-03" }));
let authUser = null;
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: authUser }) })); // MEH-4232
// MEH-4467: the card itself is tested in HandoverLinkCard.test.jsx; here only which list it gets.
vi.mock("@/components/dashboard/orders/HandoverLinkCard", () => ({
  default: ({ list }) => <p data-testid="handover-link-list">{JSON.stringify(list)}</p>,
}));
const accepted = vi.fn();
const prep = vi.fn();
vi.mock("@/lib/product-orders", async (orig) => ({ ...(await orig()), loadAcceptedOrders: () => accepted() }));
vi.mock("@/lib/daily-stock-owner", async (orig) => ({ ...(await orig()), loadPrepList: () => prep() }));

import { groupDay, orderDays } from "@/lib/order-day";
import { dayKind, reminderText } from "@/lib/order-reminder";
import DaySheetClient from "@/app/[locale]/producer/dashboard/orders/day/DaySheetClient";
import { shown, shownText } from "./helpers/shown-text";

const t = he.dashboard.producer.orders;
let n = 0;
/** An accepted order; Friday 4.12 09:00 Israel unless `start` says otherwise. */
function order(over = {}) {
  n += 1;
  return {
    id: `0d000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    status: "confirmed", fulfilment: "pickup",
    slot_start: "2026-12-04T07:00:00Z", slot_end: "2026-12-04T08:00:00Z",
    items: [{ name: "חלה", qty: 2, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
    customer_name: `לקוחה ${n}`, customer_phone: "972501234567",
    delivery_city: null, delivery_address: null, place_label: null, note: null, owed: false,
    ...over,
  };
}
const delivery = (city, address, over = {}) => order({ fulfilment: "delivery", delivery_city: city, delivery_address: address, ...over });

describe("reminderText (MEH-4202)", () => {
  const fake = (key, v) => `${key}|${v.name}|${v.when}|${v.date}|${v.from}-${v.until}|${v.place}`;
  it("names today, tomorrow, or a dated day on the Israel calendar", () => {
    expect(dayKind("2026-12-03", "2026-12-03")).toBe("today");
    expect(dayKind("2026-12-04", "2026-12-03")).toBe("tomorrow");
    expect(dayKind("2027-01-01", "2026-12-31")).toBe("tomorrow");
    expect(dayKind("2026-12-06", "2026-12-03")).toBe("other");
  });
  it("picks pickup, pickup with a place, or delivery, with her first name", () => {
    const ctx = { today: "2026-12-03", locale: "he", t: fake };
    expect(reminderText(order({ customer_name: "דנה כהן" }), ctx)).toBe("pickup|דנה|tomorrow|יום שישי 4.12|09:00-10:00|");
    expect(reminderText(order({ place_label: " שוק הנמל " }), ctx)).toMatch(/^pickup_place\|.*\|שוק הנמל$/);
    expect(reminderText(delivery("חיפה", "הנביאים 3", { place_label: "צפון" }), ctx)).toMatch(/^delivery\|/);
  });
});

describe("groupDay", () => {
  it("a day with no order is empty", () => {
    expect(groupDay([order()], "2026-12-05")).toEqual({ count: 0, pickups: [], deliveries: [] });
  });

  it("one place: one group with no heading", () => {
    const day = groupDay([order(), order()], "2026-12-04");
    expect(day.pickups).toHaveLength(1);
    expect(day.pickups[0].label).toBe("");
    expect(day.pickups[0].orders).toHaveLength(2);
  });

  it("many places: a group each, deliveries in driving order", () => {
    const a = order({ place_label: "שוק הנמל" });
    const b = order({ place_label: "החנות בכפר", slot_start: "2026-12-04T09:00:00Z" });
    const c = order({ place_label: "החנות בכפר" });
    const late = delivery("תל אביב", "הרצל 9");
    const early = delivery("חיפה", "הנביאים 3");
    const near = delivery("חיפה", "אלנבי 1");
    const day = groupDay([a, b, c, late, early, near, order({ slot_start: "2026-12-05T07:00:00Z" })], "2026-12-04");
    expect(day.count).toBe(6);
    expect(day.pickups.map((g) => g.label)).toEqual(["החנות בכפר", "שוק הנמל"]);
    expect(day.pickups[0].orders.map((o) => o.id)).toEqual([c.id, b.id]);
    expect(day.deliveries[0].orders.map((o) => o.id)).toEqual([near.id, early.id, late.id]);
  });

  it("orderDays: the days from today on, soonest first, once each", () => {
    const orders = [order({ slot_start: "2026-12-06T07:00:00Z" }), order(), order(), order({ slot_start: "2026-12-01T07:00:00Z" })];
    expect(orderDays(orders, "2026-12-03")).toEqual(["2026-12-04", "2026-12-06"]);
  });

  it("an order at 00:30 Israel time belongs to that Israel day, not the UTC one", () => {
    const night = order({ slot_start: "2026-12-03T22:30:00Z", slot_end: "2026-12-03T23:00:00Z" });
    expect(groupDay([night], "2026-12-04").count).toBe(1);
    expect(groupDay([night], "2026-12-03").count).toBe(0);
    expect(orderDays([night], "2026-12-04")).toEqual(["2026-12-04"]);
  });

  it("house numbers sort as numbers: הרצל 2 before הרצל 10", () => {
    const ten = delivery("חיפה", "הרצל 10");
    const two = delivery("חיפה", "הרצל 2");
    expect(groupDay([ten, two], "2026-12-04").deliveries[0].orders.map((o) => o.id)).toEqual([two.id, ten.id]);
  });
});

function show() {
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <DaySheetClient />
    </NextIntlClientProvider>,
  );
}

describe("DaySheetClient", () => {
  afterEach(() => vi.useRealTimers());
  // The day names read the clock: Thursday 3.12, so Friday 4.12 is «מחר».
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-03T10:00:00Z"));
    search = "d=2026-12-04";
    accepted.mockReset();
    replace.mockClear();
    prep.mockReset();
    prep.mockResolvedValue([{ day: "2026-12-04", lines: [{ product_id: "p1", variant_id: null, name: "חלה", variant_name: null, confirmed: 6, waiting: 1, limit: null }] }]);
  });

  it("a weighed order still owed says its sum is an estimate (MEH-4186)", async () => {
    accepted.mockResolvedValue([
      order({ owed: true, estimated_total_agorot: 5600, has_estimate: true, final_total_agorot: null }),
    ]);
    show();
    await screen.findByTestId("order-day-sheet");
    expect(screen.getByTestId("order-day-to-pay")).toHaveTextContent("לתשלום: 56 ₪");
    expect(screen.getByTestId("order-day-estimate")).toHaveTextContent("מחיר משוער");
  });

  it("a logged deposit: the row says what is left to collect (MEH-4467)", async () => {
    accepted.mockResolvedValue([order({ owed: true, estimated_total_agorot: 32000, paid_agorot: 10000, left_to_pay_agorot: 22000 })]);
    show();
    await screen.findByTestId("order-day-sheet");
    expect(screen.getByTestId("order-day-to-pay")).toHaveTextContent("לתשלום: 220 ₪");
  });

  it("shows what to pack, the places, and a delivery with Waze and a call", async () => {
    accepted.mockResolvedValue([
      order({ place_label: "שוק הנמל" }),
      order({ place_label: "החנות בכפר", owed: true, estimated_total_agorot: 5600 }),
      delivery("חיפה", "הנביאים 3"),
      order({ slot_start: "2026-12-06T07:00:00Z" }),
    ]);
    show();
    await screen.findByTestId("order-day-sheet");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("ההזמנות של מחר");
    expect(screen.getByTestId("order-day-count")).toHaveTextContent("3 הזמנות מאושרות");
    expect(screen.getByTestId("order-day-pack")).toHaveTextContent(/6 × \u2068?חלה/);
    const pickups = screen.getByTestId("order-day-pickups");
    expect(within(pickups).getAllByTestId("order-day-group")).toHaveLength(2);
    expect(within(pickups).getByText(/החנות בכפר\u2069? \(1\)/)).toBeInTheDocument();
    expect(within(pickups).getAllByTestId("order-day-owed")).toHaveLength(1);
    // MEH-4186: whoever hands it over knows how much to collect (2 × 28 ₪).
    expect(within(pickups).getByTestId("order-day-to-pay")).toHaveTextContent("לתשלום: 56 ₪");
    expect(within(pickups).getAllByTestId("order-day-to-pay")).toHaveLength(1);
    expect(within(pickups).queryByTestId("order-day-estimate")).toBeNull();
    const deliveries = screen.getByTestId("order-day-deliveries");
    expect(within(deliveries).getByTestId("order-day-address")).toHaveTextContent("הנביאים 3");
    fireEvent.click(within(deliveries).getByTestId("order-day-nav"));
    expect(screen.getByTestId("order-day-nav-links").querySelector("a").getAttribute("href")).toContain("waze.com/ul?q=");
    expect(within(deliveries).getByTestId("order-day-call")).toHaveAttribute("href", "tel:+972501234567");
    // Two days have orders: she can switch.
    expect(within(screen.getByTestId("order-day-chips")).getAllByRole("radio")).toHaveLength(2);
  });

  it("a parcel shows its day and no hours, as on the order card (MEH-4293)", async () => {
    // Its stored slot is the whole working day, 08:00–20:00 Israel time.
    accepted.mockResolvedValue([
      { ...delivery("חיפה", "הנביאים 3"), fulfilment: "shipping", slot_start: "2026-12-04T06:00:00Z", slot_end: "2026-12-04T18:00:00Z" },
      order(),
    ]);
    show();
    await screen.findByTestId("order-day-sheet");
    const parcel = within(screen.getByTestId("order-day-deliveries")).getByTestId("order-day-row");
    expect(parcel).toHaveTextContent("משלוח לכל הארץ: החבילה יוצאת ב");
    expect(parcel).not.toHaveTextContent("08:00");
    expect(within(screen.getByTestId("order-day-pickups")).getByTestId("order-day-row")).toHaveTextContent(/\d\d:\d\d–\d\d:\d\d/);
  });

  it("a business with one place sees one plain list, no place headings", async () => {
    accepted.mockResolvedValue([order(), order()]);
    show();
    await screen.findByTestId("order-day-sheet");
    expect(screen.queryByRole("heading", { level: 3 })).toBeNull();
    expect(screen.queryByTestId("order-day-deliveries")).toBeNull();
    expect(screen.queryByTestId("order-day-chips")).toBeNull();
    expect(screen.getAllByTestId("order-day-row")).toHaveLength(2);
  });

  it("one named pickup point is still one plain list, with no place heading", async () => {
    accepted.mockResolvedValue([order({ place_label: "החנות, הרצל 5" }), order({ place_label: "החנות, הרצל 5" })]);
    show();
    await screen.findByTestId("order-day-sheet");
    expect(screen.queryByRole("heading", { level: 3 })).toBeNull();
    expect(screen.getAllByTestId("order-day-row")).toHaveLength(2);
  });

  it("packs only what is confirmed, with no «all kinds» sum row", async () => {
    prep.mockResolvedValue([{ day: "2026-12-04", lines: [
      { product_id: "p1", variant_id: "v1", name: "חלה", variant_name: "קטנה", confirmed: 6, waiting: 0, limit: null, product_limit: 20 },
      { product_id: "p1", variant_id: "v2", name: "חלה", variant_name: "גדולה", confirmed: 4, waiting: 0, limit: null, product_limit: 20 },
      { product_id: "p2", variant_id: null, name: "עוגה", variant_name: null, confirmed: 0, waiting: 3, limit: null },
    ] }]);
    accepted.mockResolvedValue([order()]);
    show();
    const pack = await screen.findByTestId("order-day-pack");
    expect(within(pack).getAllByTestId("order-day-pack-line")).toHaveLength(2);
    expect(pack).not.toHaveTextContent("עוגה");
  });

  it("a day chip switches the day in place", async () => {
    accepted.mockResolvedValue([order(), order({ slot_start: "2026-12-06T07:00:00Z" })]);
    show();
    const chips = within(await screen.findByTestId("order-day-chips")).getAllByRole("radio");
    fireEvent.click(chips[1]);
    expect(replace).toHaveBeenCalledWith("/producer/dashboard/orders/day?d=2026-12-06", { scroll: false });
  });

  it("a day that is not on the calendar falls back to the first order day", async () => {
    search = "d=2026-13-45";
    accepted.mockResolvedValue([order()]);
    show();
    await screen.findByTestId("order-day-sheet");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("ההזמנות של מחר");
  });

  it("an order the owner added carries a WhatsApp reminder with the day, the time and the place (MEH-4202)", async () => {
    accepted.mockResolvedValue([
      order({ source: "owner", place_label: "שוק הנמל" }),
      order({ source: "owner", place_label: "החנות בכפר" }),
      delivery("חיפה", "הנביאים 3", { source: "owner" }),
      order({ source: "owner", customer_phone: null, place_label: "שוק הנמל" }),
      // A site order: the site sends its own day-before WhatsApp, so no second one.
      order({ source: "site", place_label: "שוק הנמל" }),
      order({ place_label: "שוק הנמל" }),
    ]);
    show();
    await screen.findByTestId("order-day-sheet");
    const links = screen.getAllByTestId("order-day-reminder");
    // Three owner orders with a phone; the phoneless one and both site orders get none.
    expect(links).toHaveLength(3);
    expect(screen.getAllByTestId("order-day-call")).toHaveLength(5);
    const texts = links.map((a) => new URL(a.getAttribute("href")).searchParams.get("text"));
    expect(texts.some((x) => x.includes("מחכה לאיסוף מחר בין 09:00 ל-10:00") && x.includes("מקום האיסוף: שוק הנמל"))).toBe(true);
    expect(texts.some((x) => x.includes("תגיע אליכם מחר בין 09:00 ל-10:00"))).toBe(true);
    expect(links[0].getAttribute("href")).toContain("972501234567");
  });

  it("a reminder for a later day names the weekday and date, and a delivery names no place", async () => {
    search = "d=2026-12-06";
    accepted.mockResolvedValue([
      order({ source: "owner", slot_start: "2026-12-06T07:00:00Z", slot_end: "2026-12-06T08:00:00Z" }),
      delivery("חיפה", "הנביאים 3", { source: "owner", slot_start: "2026-12-06T07:00:00Z", slot_end: "2026-12-06T08:00:00Z", place_label: "צפון" }),
    ]);
    show();
    await screen.findByTestId("order-day-sheet");
    const texts = screen.getAllByTestId("order-day-reminder").map((a) => new URL(a.getAttribute("href")).searchParams.get("text"));
    expect(texts[0]).toContain("מחכה לאיסוף ביום ראשון 6.12 בין 09:00 ל-10:00.");
    expect(texts[1]).toContain("תגיע אליכם ביום ראשון 6.12");
    expect(texts[1]).not.toContain("צפון");
    expect(texts.join("")).not.toMatch(/undefined|[\u2066-\u2069]/);
    // Hidden in print with the call link.
    expect(screen.getAllByTestId("order-day-reminder")[0].closest(".print\\:hidden")).not.toBeNull();
  });

  it("a day with nothing confirmed says so, and offers no print", async () => {
    search = "d=2026-12-09";
    accepted.mockResolvedValue([order()]);
    show();
    expect(await screen.findByTestId("order-day-empty")).toHaveTextContent(t.day.empty);
    expect(screen.queryByTestId("order-day-print")).toBeNull();
  });

  it("a failed read says so instead of an empty day", async () => {
    accepted.mockRejectedValue(new Error("down"));
    show();
    expect(await screen.findByTestId("order-day-failed")).toHaveTextContent(t.day.load_error);
    expect(screen.queryByTestId("order-day-empty")).toBeNull();
  });

  it("the pack counts failing still shows the orders", async () => {
    accepted.mockResolvedValue([order()]);
    prep.mockRejectedValue(new Error("down"));
    show();
    await waitFor(() => expect(screen.getByTestId("order-day-pack")).toHaveTextContent(shown(t.prep.load_error)));
    expect(screen.getAllByTestId("order-day-row")).toHaveLength(1);
    // «נסו שוב» on the counts, while the orders read fails: the orders stay.
    accepted.mockClear();
    accepted.mockRejectedValue(new Error("down"));
    prep.mockResolvedValue([]);
    fireEvent.click(within(screen.getByTestId("order-day-pack")).getByRole("button", { name: he.error.retry }));
    await waitFor(() => expect(screen.queryByText(shownText(t.prep.load_error))).toBeNull());
    expect(accepted).toHaveBeenCalledTimes(1);
    expect(screen.getAllByTestId("order-day-row")).toHaveLength(1);
    expect(screen.queryByTestId("order-day-failed")).toBeNull();
  });
  // MEH-4299: the printed sheet — a box to tick for every order and every
  // pack line (paper only), and the brand line at its head, paper only too.
  // jsdom applies no CSS, so «paper only» is read off the classes; the print
  // look itself is checked on the rendered PDF (PR evidence).
  it.each([
    [1, "one order"],
    [3, "three orders"],
  ])("prints a tick box per order and per pack line: %i (%s)", async (n) => {
    accepted.mockResolvedValue(Array.from({ length: n }, () => order()));
    show();
    await screen.findByTestId("order-day-sheet");
    const rows = screen.getAllByTestId("order-day-row");
    expect(rows).toHaveLength(n);
    for (const row of rows) expect(within(row).getAllByTestId("order-day-checkbox")).toHaveLength(1);
    const packLines = screen.getAllByTestId("order-day-pack-line");
    for (const line of packLines) expect(within(line).getAllByTestId("order-day-checkbox")).toHaveLength(1);
    expect(screen.getAllByTestId("order-day-checkbox")).toHaveLength(n + packLines.length);
    for (const box of screen.getAllByTestId("order-day-checkbox")) expect(box.className).toMatch(/\bhidden\b.*\bprint:block\b/);
    const brand = screen.getByTestId("order-day-brand");
    expect(brand.className).toMatch(/\bhidden\b.*\bprint:flex\b/);
    expect(brand.querySelector("[data-seed-mark]")).not.toBeNull();
  });

  describe("the courier link (MEH-4467)", () => {
    afterEach(() => { authUser = null; });
    const listShown = async () => {
      await screen.findByTestId("order-day-sheet");
      return screen.queryByTestId("handover-link-list");
    };

    it("a day with one delivery zone offers that zone's link without a split", async () => {
      authUser = { role: "producer" };
      accepted.mockResolvedValue([delivery("חיפה", "הרצל 2", { place_label: "צפון" }), delivery("חיפה", "הרצל 4", { place_label: "צפון" })]);
      show();
      expect(JSON.parse((await listShown()).textContent)).toEqual({ day: "2026-12-04", fulfilment: "delivery", place: "צפון" });
    });

    it("a day with one pickup point with no name offers its link", async () => {
      authUser = { role: "producer" };
      accepted.mockResolvedValue([order()]);
      show();
      expect(JSON.parse((await listShown()).textContent)).toEqual({ day: "2026-12-04", fulfilment: "pickup", place: "" });
    });

    it("a day with two places offers none until one is chosen, and staff get none (control)", async () => {
      authUser = { role: "producer" };
      accepted.mockResolvedValue([order({ place_label: "שוק הנמל" }), delivery("חיפה", "הרצל 2")]);
      const first = show();
      expect(await listShown()).toBeNull();
      first.unmount();
      authUser = { role: "staff" };
      accepted.mockResolvedValue([order()]);
      show();
      expect(await listShown()).toBeNull();
    });
  });
});
