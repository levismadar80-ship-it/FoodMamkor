/**
 * MEH-4480: what the owner's surprise bags screen shows, from the three lists
 * it reads. The table of states lives here; RescueDashboardTab.test.jsx checks
 * that the screen draws it.
 */
import { describe, expect, it } from "vitest";
import { rescueDay } from "@/lib/rescue-day";

const TODAY = "2026-12-22"; // a Tuesday
const TOMORROW = "2026-12-23"; // Wednesday, bit 8
const WEDNESDAY = 8;
const at = (day, hhmm) => `${day}T${hhmm}:00+02:00`;
const NOON = Date.parse(at(TODAY, "12:00"));
const NIGHT = Date.parse(at(TODAY, "21:00"));

const offer = (id, over = {}) => {
  const date = over.date ?? TODAY;
  return { id, producer_location_id: "a", date, qty_total: 4, qty_left: 4, status: "active", price_agorot: 1500, leftover: 0, qty_donated: 0, item_name: null, pickup_start: at(date, "18:00"), pickup_end: at(date, "20:00"), ...over };
};
const order = (id, offerId, over = {}) => {
  const date = over.date ?? TODAY;
  return { id, offer_id: offerId, date, qty: 1, status: "reserved", pickup_code: "4821", pickup_start: at(date, "18:00"), pickup_end: at(date, "20:00"), ...over };
};
const routine = (loc, over = {}, schedule = {}) => ({
  producer_location_id: loc,
  publishing: true,
  closed_days: [],
  schedule: { weekdays: WEDNESDAY, qty: 3, pickup_start: "18:00", pickup_end: "20:00", price_agorot: 1500, paused: false, skip_dates: [], ...schedule },
  ...over,
});
const read = (over = {}) => rescueDay({ offers: [], orders: [], schedules: [], now: NOON, today: TODAY, ...over });

describe("nothing out", () => {
  it("is quiet only when both lists were read and are empty", () => {
    expect(read().quiet).toBe(true);
    expect(read({ offers: null }).quiet).toBe(false);
    expect(read({ orders: null }).quiet).toBe(false);
  });
  it("is not quiet with a bag today, a bag tomorrow or a routine bag on its way", () => {
    expect(read({ offers: [offer("1")] }).quiet).toBe(false);
    expect(read({ offers: [offer("1", { date: TOMORROW })] }).quiet).toBe(false);
    expect(read({ schedules: [routine("a")] }).quiet).toBe(false);
  });
  it("is quiet when the only thing for tomorrow is a skipped day, which still shows", () => {
    const day = read({ schedules: [routine("a", {}, { skip_dates: [TOMORROW] })] });
    expect(day.quiet).toBe(true);
    expect(day.tomorrow.points).toHaveLength(1);
    expect(day.tomorrow.bags).toBe(0);
  });
  it("is quiet when the only bag was cancelled before anyone reserved it", () => {
    expect(read({ offers: [offer("1", { status: "cancelled" })] })).toMatchObject({ quiet: true, cards: [] });
  });
});

describe("today's cards", () => {
  it("gives two bags at one point a card each, with their own orders, open ones first", () => {
    const day = read({ offers: [offer("1"), offer("2")], orders: [order("x", "1", { status: "handed" }), order("y", "1"), order("z", "2")] });
    expect(day.cards.map((c) => c.orders.map((o) => o.id))).toEqual([["y", "x"], ["z"]]);
  });
  it("still shows orders whose bag was not read (a staff member)", () => {
    const [card] = read({ offers: null, orders: [order("x", "1")] }).cards;
    expect(card).toMatchObject({ offer: null, cancellable: false });
    expect(card.orders).toHaveLength(1);
  });
  it("keeps a cancelled bag that had orders, with no cancel link", () => {
    const day = read({ offers: [offer("1", { status: "cancelled" })], orders: [order("x", "1", { status: "cancelled" })] });
    expect(day.cards).toHaveLength(1);
    expect(day.cards[0].cancellable).toBe(false);
    expect(day.handingOver).toBe(false);
  });
});

describe("the code box", () => {
  it("stays while a window is open, or an order is still unmarked after it", () => {
    expect(read({ offers: [offer("1")] }).handingOver).toBe(true);
    expect(read({ now: NIGHT, offers: [offer("1", { leftover: 3 })], orders: [order("x", "1")] }).handingOver).toBe(true);
  });
  it("goes once every window is over and every order is marked", () => {
    const day = read({ now: NIGHT, offers: [offer("1", { leftover: 3 })], orders: [order("x", "1", { status: "handed" })] });
    expect(day).toMatchObject({ handingOver: false, leftoverTotal: 3, endedToday: 1 });
  });
  it("is not there for a bag that is only for tomorrow", () => {
    expect(read({ offers: [offer("1", { date: TOMORROW })] })).toMatchObject({ handingOver: false, cards: [] });
  });
});

describe("tomorrow", () => {
  it.each([
    ["the routine's own bag", {}, false],
    ["another price", { price_agorot: 2000 }, true],
    ["another quantity", { qty_total: 9 }, true],
    ["another hour", { pickup_end: at(TOMORROW, "21:00") }, true],
  ])("tells the routine's bag from one published by hand: %s", (_name, over, byHand) => {
    const day = read({ schedules: [routine("a")], offers: [offer("1", { date: TOMORROW, qty_total: 3, ...over })] });
    expect(day.tomorrow.points[0].byHand).toBe(byHand);
  });
  it("counts a routine point once, by the bag that is already up", () => {
    const day = read({ schedules: [routine("a")], offers: [offer("1", { date: TOMORROW, qty_total: 5 })], orders: [order("x", "1", { date: TOMORROW, qty: 2 })] });
    expect(day.tomorrow).toMatchObject({ open: 1, bags: 5, reserved: 2 });
  });
  it("adds a bag published by hand at another point, and leaves skipped, paused and closed points out", () => {
    const day = read({
      schedules: [routine("a"), routine("b", {}, { skip_dates: [TOMORROW] }), routine("c", {}, { paused: true }), routine("d", { closed_days: [TOMORROW] })],
      offers: [offer("1", { date: TOMORROW, producer_location_id: "e", qty_total: 6 })],
    });
    expect(day.tomorrow).toMatchObject({ open: 2, bags: 9 });
    expect(day.tomorrow.points.map((p) => p.id)).toEqual(["a", "b", "e"]);
  });
  it("counts a single item apart from the bags, and it does not stop the routine's bag", () => {
    const day = read({ schedules: [routine("a")], offers: [offer("1", { date: TOMORROW, item_name: "עוגת גבינה", qty_total: 1 })] });
    expect(day.tomorrow).toMatchObject({ open: 1, bags: 3, items: 1 });
  });
  it("uses the weekday's own quantity when it has one", () => {
    const own = [{ weekday: WEDNESDAY, qty: 7, pickup_start: "13:00", pickup_end: "14:00" }];
    expect(read({ schedules: [routine("a", {}, { day_hours: own })] }).tomorrow.bags).toBe(7);
  });
});

describe("orders that were not read", () => {
  it("no card says it has none, and none can be cancelled", () => {
    const day = read({ orders: null, offers: [offer("1"), offer("2", { date: TOMORROW })] });
    expect(day.cards[0]).toMatchObject({ ordersRead: false, cancellable: false });
    expect(day.tomorrow.points[0].cards[0].cancellable).toBe(false);
    expect(day).toMatchObject({ ordersRead: false, handingOver: false, quiet: false });
  });
});

// MEH-3180: the reminder about an unmarked bag sends the business here.
describe("a past bag nobody marked", () => {
  const YESTERDAY = "2026-12-21";
  it("gets its own dated card, outside today's cards and counters", () => {
    const day = read({ offers: [offer("1")], orders: [order("x", "1"), order("old", "9", { date: YESTERDAY })] });
    expect(day.cards.map((c) => c.id)).toEqual(["1"]);
    expect(day.counters.reserved).toBe(1);
    expect(day.earlier).toMatchObject([{ id: "9", date: YESTERDAY, closed: true, cancellable: false }]);
  });
  it("is empty without one, and before the orders are read", () => {
    expect(read({ orders: [order("x", "1")] }).earlier).toEqual([]);
    expect(read({ orders: null }).earlier).toEqual([]);
  });
  it("leaves today's bag in place when midnight passes on an open screen", () => {
    const day = read({ offers: [offer("1", { date: YESTERDAY })], orders: [order("x", "1", { date: YESTERDAY })] });
    expect(day.earlier).toEqual([]);
    expect(day.cards.map((c) => c.orders.length)).toEqual([1]);
  });
});
