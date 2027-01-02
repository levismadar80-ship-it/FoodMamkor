/**
 * «איך תרצו לקבל את ההזמנה?» — the handover options a buyer can pick before
 * WhatsApp opens: each pickup point and each delivery zone, with its next
 * date. Counts 0 / 1 / many are the three states the contact button reads
 * (0 → the plain message, 1 → that option in the message, many → the choice).
 */
import { describe, it, expect } from "vitest";
import { handoverOptions } from "@/lib/handover-options";

// Tue 24/11/2026 09:00 Israel.
const NOW = new Date("2026-11-24T07:00:00Z");

const point = (over = {}) => ({
  id: "p1",
  kind: "pickup",
  label: "החקלאים באים",
  city: "נתניה",
  pickup_days: ["שלישי"],
  order_cutoff_day: null,
  order_cutoff_time: null,
  ...over,
});

describe("handoverOptions — count", () => {
  it("nothing set: no options", () => {
    expect(handoverOptions({ locations: [], delivery_areas: [] }, { now: NOW })).toEqual([]);
  });

  // MEH-4206: a market stall is a pickup place, like a point; a branch is not.
  it("a branch is not a pickup option, a market stand is", () => {
    const p = { locations: [point({ kind: "branch" }), point({ kind: "market_stand", id: "m" })] };
    expect(handoverOptions(p, { now: NOW }).map((o) => o.key)).toEqual(["pickup:m"]);
  });

  it("one pickup point: one option with its next date", () => {
    const [o, ...rest] = handoverOptions({ locations: [point()] }, { now: NOW });
    expect(rest).toHaveLength(0);
    expect(o).toMatchObject({ kind: "pickup", key: "pickup:p1", place: "החקלאים באים" });
    expect(o.next).toEqual({ date: "2026-12-01", dayIndex: 2 });
  });

  it("many: soonest first, a point with no days last", () => {
    const p = {
      locations: [
        point({ id: "a", label: "א", pickup_days: ["שלישי"] }),
        point({ id: "b", label: "ב", pickup_days: [] }),
        point({ id: "c", label: "ג", pickup_days: ["רביעי"] }),
      ],
    };
    expect(handoverOptions(p, { now: NOW }).map((o) => o.place)).toEqual(["ג", "א", "ב"]);
  });
});

describe("handoverOptions — what a row is called", () => {
  it("a point without a label is named by its address, then its city", () => {
    const p = { locations: [point({ label: null, address: "הרצל 3", city: "חדרה" }), point({ id: "x", label: "", address: null, city: "עפולה" })] };
    expect(handoverOptions(p, { now: NOW }).map((o) => o.place).sort()).toEqual(["הרצל 3", "עפולה"]);
  });

  it("a point's own cutoff moves its date: past Monday 20:00, the Tuesday after", () => {
    const p = { locations: [point({ order_cutoff_day: "שני", order_cutoff_time: "20:00" })] };
    // Tue 24/11 09:00: this week's Monday cutoff has passed → Tue 1/12.
    expect(handoverOptions(p, { now: NOW })[0].next?.date).toBe("2026-12-01");
  });
});

describe("handoverOptions — delivery", () => {
  const area = (city, zone, days = ["חמישי"]) => ({ city, zone_name: zone, delivery_days: days });

  it("zones plus areas outside every zone: the zones and one more for the rest", () => {
    const p = { delivery_areas: [area("חיפה", "צפון"), area("אילת", null, ["ראשון"])] };
    expect(handoverOptions(p, { now: NOW }).map((o) => [o.place, o.placeKind])).toEqual([
      ["צפון", "zone"],
      [null, null],
    ]);
    const mine = handoverOptions(p, { now: NOW, city: "אילת" });
    expect(mine.map((o) => [o.place, o.placeKind])).toEqual([["צפון", "zone"], ["אילת", "city"]]);
  });

  it("named zones: one option per zone, not per city", () => {
    const p = { delivery_areas: [area("חיפה", "צפון"), area("עכו", "צפון"), area("תל אביב", "מרכז", ["שני"])] };
    const out = handoverOptions(p, { now: NOW });
    expect(out.map((o) => o.place)).toEqual(["צפון", "מרכז"]);
    expect(out.every((o) => o.kind === "delivery")).toBe(true);
  });

  it("no zones, the buyer's city is covered: one option for her city", () => {
    const p = { delivery_areas: [area("חיפה", null), area("עכו", null, ["ראשון"])] };
    const out = handoverOptions(p, { now: NOW, city: "עכו" });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ kind: "delivery", place: "עכו", key: "delivery:city:עכו" });
    expect(out[0].next?.dayIndex).toBe(0);
  });

  it("no zones, her city unknown or not covered: one generic delivery option", () => {
    const p = { delivery_areas: [area("חיפה", null)] };
    for (const city of [null, "אילת"]) {
      const out = handoverOptions(p, { now: NOW, city });
      expect(out).toHaveLength(1);
      expect(out[0]).toMatchObject({ kind: "delivery", place: null, key: "delivery" });
    }
  });

  it("nationwide, and the buyer's town is excluded: no delivery there, a row for the town or not", () => {
    const shop = { offers_delivery: true, delivery_nationwide: true, delivery_excluded_cities: ["אילת"] };
    const areas = [{ id: "a1", city: "אילת", delivery_days: ["שלישי"] }];
    for (const delivery_areas of [[], areas]) {
      expect(handoverOptions({ ...shop, delivery_areas }, { now: NOW, city: "אילת" })).toEqual([]);
      expect(handoverOptions({ ...shop, delivery_areas }, { now: NOW, city: "חיפה" })).toHaveLength(1);
    }
  });

  it("nationwide with no areas: one generic delivery option", () => {
    const out = handoverOptions({ offers_delivery: true, delivery_nationwide: true }, { now: NOW });
    expect(out).toEqual([expect.objectContaining({ kind: "delivery", place: null })]);
  });
});

describe("handoverOptions — vacation", () => {
  it("on vacation: the options stay, with no date", () => {
    const p = { locations: [point()], availability_state: "on_vacation" };
    const out = handoverOptions(p, { now: NOW });
    expect(out).toHaveLength(1);
    expect(out[0].next).toBeNull();
  });
});

describe("handoverOptions — same date as the page (MEH-4157 review)", () => {
  const area = (city, days, over = {}) => ({ city, delivery_days: days, ...over });

  it("a zone whose rows differ in days takes the first row's days, like the zone card", () => {
    const p = { delivery_areas: [area("נתניה", ["ראשון"], { zone_name: "השרון" }), area("חדרה", ["חמישי"], { zone_name: "השרון" })] };
    const [o] = handoverOptions(p, { now: NOW });
    expect(o.next).toEqual({ date: "2026-11-29", dayIndex: 0 });
  });

  it("the buyer's city matches an alias of the row's city", () => {
    const p = { delivery_areas: [area("בנימינה", ["חמישי"])] };
    const [o] = handoverOptions(p, { now: NOW, city: "בנימינה-גבעת עדה" });
    expect(o).toMatchObject({ placeKind: "city", place: "בנימינה" });
    expect(o.next).toEqual({ date: "2026-11-26", dayIndex: 4 });
  });

  it("cities outside zones on the same days: the generic option has that date", () => {
    const p = { delivery_areas: [area("נתניה", ["חמישי"]), area("חדרה", ["חמישי"])] };
    const [o] = handoverOptions(p, { now: NOW });
    expect(o).toMatchObject({ key: "delivery", place: null });
    expect(o.next).toEqual({ date: "2026-11-26", dayIndex: 4 });
  });

  it("cities outside zones on different days: no date", () => {
    const p = { delivery_areas: [area("נתניה", ["חמישי"]), area("חדרה", ["ראשון"])] };
    expect(handoverOptions(p, { now: NOW })[0].next).toBeNull();
  });

  it("orderBy: the zone's own cutoff, none when its rows disagree", () => {
    const cut = (day, time) => ({ order_cutoff_day: day, order_cutoff_time: time });
    const same = { delivery_areas: [area("נתניה", ["חמישי"], { zone_name: "א", ...cut("שלישי", "20:00") })] };
    expect(handoverOptions(same, { now: NOW })[0].orderBy).toEqual({ dayIndex: 2, close: "20:00" });
    const mixed = {
      order_window: { tue: [{ open: "08:00", close: "12:00" }] },
      delivery_areas: [area("נתניה", ["חמישי"], { zone_name: "א", ...cut("שלישי", "20:00") }), area("חדרה", ["חמישי"], { zone_name: "א" })],
    };
    expect(handoverOptions(mixed, { now: NOW })[0].orderBy).toBeNull();
  });
});
