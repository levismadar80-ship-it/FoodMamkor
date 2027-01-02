// The orders calendar's day math and sums (lib/order-calendar.js, Refs MEH-3962).
import { describe, expect, it } from "vitest";

import { dayGroups, rangeOf, shift, summary } from "@/lib/order-calendar";

const order = (over) => ({
  id: Math.random().toString(36).slice(2),
  status: "confirmed",
  slot_start: "2026-12-10T08:00:00Z",
  estimated_total_agorot: 10000,
  final_total_agorot: null,
  delivery_fee_agorot: 0,
  paid_at: null,
  ...over,
});

describe("rangeOf", () => {
  it("a week runs Sunday to Saturday around any day of it", () => {
    // 9/12/2026 is a Wednesday.
    expect(rangeOf("week", "2026-12-09")).toEqual({ from: "2026-12-06", to: "2026-12-12" });
    expect(rangeOf("week", "2026-12-06")).toEqual({ from: "2026-12-06", to: "2026-12-12" });
    expect(rangeOf("week", "2026-12-12")).toEqual({ from: "2026-12-06", to: "2026-12-12" });
  });

  it("a month runs from the 1st to its last day, February of a leap year included", () => {
    expect(rangeOf("month", "2026-12-09")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(rangeOf("month", "2028-02-15")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
  });
});

describe("shift", () => {
  it("moves a day, a week, a month", () => {
    expect(shift("day", "2026-12-31", 1)).toBe("2027-01-01");
    expect(shift("week", "2026-12-09", -1)).toBe("2026-12-02");
    expect(shift("month", "2026-01-31", 1)).toBe("2026-02-01");
    expect(shift("month", "2026-01-15", -1)).toBe("2025-12-01");
  });
});

describe("dayGroups", () => {
  it("returns nothing for no orders", () => {
    expect(dayGroups([])).toEqual([]);
  });

  it("groups by the Israel day, not the UTC one", () => {
    // 22:30 UTC on 9/12 is 00:30 on 10/12 in Israel.
    const late = order({ slot_start: "2026-12-09T22:30:00Z" });
    const [group] = dayGroups([late]);
    expect(group.day).toBe("2026-12-10");
  });

  it("one day with several orders: sorted by time, counted and summed", () => {
    const a = order({ slot_start: "2026-12-10T12:00:00Z", estimated_total_agorot: 22000 });
    const b = order({ slot_start: "2026-12-10T08:00:00Z", final_total_agorot: 60000, delivery_fee_agorot: 3000 });
    const [group] = dayGroups([a, b]);
    expect(group.orders.map((o) => o.id)).toEqual([b.id, a.id]);
    expect(group.count).toBe(2);
    expect(group.totalAgorot).toBe(22000 + 63000);
  });

  it("leaves refused, cancelled and expired orders off; a no-show shows but does not count", () => {
    const kept = order({});
    const gone = ["declined", "cancelled", "expired"].map((status) => order({ status }));
    const noShow = order({ status: "no_show" });
    const [group] = dayGroups([kept, noShow, ...gone]);
    expect(group.orders).toHaveLength(2);
    expect(group.count).toBe(1);
    expect(group.totalAgorot).toBe(10000);
  });

  it("several days come in date order", () => {
    const days = dayGroups([
      order({ slot_start: "2026-12-12T08:00:00Z" }),
      order({ slot_start: "2026-12-07T08:00:00Z" }),
    ]).map((g) => g.day);
    expect(days).toEqual(["2026-12-07", "2026-12-12"]);
  });
});

describe("summary", () => {
  it("zero orders: three zeros", () => {
    expect(summary([])).toEqual({ count: 0, totalAgorot: 0, toCollectAgorot: 0 });
  });

  it("a logged deposit is not still to collect (MEH-4467)", () => {
    const s = summary([order({ status: "confirmed", owed: true, estimated_total_agorot: 32000, paid_agorot: 10000, left_to_pay_agorot: 22000 })]);
    expect(s).toEqual({ count: 1, totalAgorot: 32000, toCollectAgorot: 22000 });
  });

  it("still to collect = what the server marks owed; a new or paid order is not", () => {
    const s = summary([
      order({ status: "pending" }),
      order({ status: "confirmed", owed: true }),
      order({ status: "handed", paid_at: "2026-12-10T10:00:00Z", owed: false }),
      order({ status: "cancelled" }),
    ]);
    expect(s).toEqual({ count: 3, totalAgorot: 30000, toCollectAgorot: 10000 });
  });
});
