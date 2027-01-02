/** MEH-4821: adjacent inputs on opposite sides of the same business rule. */
import { describe, expect, it } from "vitest";
import { isOpeningSoon } from "@/lib/availability";
import { isDeliveryCheckerOnPage } from "@/lib/delivery-coverage";
import { extraOpenAt } from "@/lib/extra-hours";
import { handoverOptions } from "@/lib/handover-options";
import { agorotToShekels, shekelsToAgorot } from "@/lib/money";
import { keepOrderable } from "@/lib/order-cart";
import { orderDays } from "@/lib/order-day";
import { deliveryHourDays } from "@/lib/order-delivery-terms";
import { lateChoices } from "@/lib/order-late";
import { asksForAWeek } from "@/lib/order-repeat";
import { handoverOf } from "@/lib/product-orders";
import { priceNow } from "@/lib/product-price";
import { lineKey, variantPrice } from "@/lib/product-variants";
import { storeOpenStatus } from "@/lib/store-open-status";

const now = new Date("2026-12-10T10:00:00+02:00");
const shop = { opening_date: "2026-12-10", opening_hours: "Thu 09:00-19:00" };
const tomorrow = { ...shop, opening_date: "2026-12-11" };
const product = {
  id: "p", in_stock: true, price_min: 12,
  variants: [
    { id: "small", price_agorot: 500, in_stock: false },
    { id: "large", price_agorot: 1250, in_stock: true },
  ],
};
const order = {
  status: "confirmed", slot_start: "2026-12-10T23:00:00+02:00", slot_end: "2026-12-10T23:30:00+02:00",
};

describe("same business decision at its boundary", () => {
  it("money rounds to the nearer agora on both sides of a half", () => {
    expect([1.234, 1.236].map((value) => shekelsToAgorot(value))).toEqual([123, 124]);
    expect(agorotToShekels(123)).toBeCloseTo(1.23, 6);
  });
  it("variant minimum ignores a cheaper unavailable size", () => {
    expect(variantPrice(product)).toEqual({ shekels: 12.5, from: false });
  });
  it("cart drops both an unavailable size and a stale unsized pick", () => {
    const large = lineKey("p", "large");
    expect(keepOrderable({ p: 1, [lineKey("p", "small")]: 2, [large]: 3 }, [product])).toEqual({ [large]: 3 });
  });
  it("price switches back to the available size at the exact expiry", () => {
    const sale = { price_agorot: 900, regular_agorot: 1250, ends_at: now.toISOString() };
    const offer = { ...product, sale };
    expect(priceNow(offer, new Date(now.getTime() - 1))?.sale).toEqual(sale);
    expect(priceNow(offer, now)).toEqual({ text: "12.50\u00A0₪", from: false, sale: null });
  });
  it("availability starts on the opening date", () => {
    expect(isOpeningSoon(shop, "2026-12-09")).toBe(true);
    expect(isOpeningSoon(shop, "2026-12-10")).toBe(false);
  });
  it("store status respects opening day even during regular hours", () => {
    expect(storeOpenStatus(tomorrow, now)).toBeNull();
    expect(storeOpenStatus(shop, now)?.kind).toBe("open");
  });
  it("extra service marked always open still waits for opening day", () => {
    const fridge = { kind: "self_service", always_open: true };
    expect(extraOpenAt(tomorrow, now)(fridge)).toBe(false);
    expect(extraOpenAt(shop, now)(fridge)).toBe(true);
  });
  it("delivery checker counts distinct towns, including separate neighbourhoods", () => {
    const areas = ["עכו", "חיפה", "יפו", "תל אביב-יפו", "אילת", "הרצליה"].map((city) => ({ city }));
    const shown = (city) => isDeliveryCheckerOnPage({ offersDelivery: true, areas: [...areas, { city }] });
    expect(shown("הרצלייה")).toBe(false);
    expect(shown("נתניה")).toBe(true);
  });
  it("handover exclusions take precedence over nationwide delivery for an alias", () => {
    const nationwide = { offers_delivery: true, delivery_nationwide: true, delivery_excluded_cities: ["הרצליה"] };
    expect(handoverOptions(nationwide, { now, city: "הרצלייה" })).toEqual([]);
    expect(handoverOptions(nationwide, { now, city: "חיפה" }).map((option) => option.kind)).toEqual(["delivery"]);
  });
  it("delivery days separate shared hours, zones and pickup", () => {
    expect(deliveryHourDays([
      { fulfilment: "delivery", weekday: 0 }, { fulfilment: "delivery", weekday: 6, zone_name: "צפון" },
      { fulfilment: "pickup", weekday: 1 },
    ])).toEqual({ shared: ["ראשון"], byZone: { צפון: ["שבת"] } });
  });
  it("order days include Israel midnight and exclude the previous second", () => {
    const orders = ["21:59:59", "22:00:00", "22:00:01"].map((time) => ({ slot_start: `2026-12-09T${time}Z` }));
    expect(orderDays(orders, "2026-12-10")).toEqual(["2026-12-10"]);
  });
  it("late choices allow a finish at midnight but never after", () => {
    expect(lateChoices(order, now)).toEqual([{ minutes: 15, starts: "23:15" }, { minutes: 30, starts: "23:30" }]);
  });
  it("order handover treats a proposal differently from an agreement", () => {
    const timed = { ...order, time_coordinated: true, handover_start: "2026-12-10T23:10:00+02:00", handover_end: order.slot_end };
    expect(handoverOf({ ...timed, status: "change_proposed" })).toEqual({ start: order.slot_start, end: order.slot_end, open: true });
    expect(handoverOf(timed)).toEqual({ start: timed.handover_start, end: timed.handover_end, open: false });
  });
  it("repeat lead time reaches a week at exactly 168 hours", () => {
    expect([167, 168].map((hours) => asksForAWeek({ lead_time_hours: hours }))).toEqual([false, true]);
  });
});
