import { describe, it, expect } from "vitest";
import { holidayWindow, groupBuyDay, pickHolidayOffers, OFFERS_MAX } from "@/lib/holiday-offers";

/**
 * Holiday page «לקראת {name}»: events and group buys dated from 21 days before
 * the holiday's first day to 8 days after it, never before today.
 * States: 0 / 1 / many (capped), window edges, a group buy dated by pickup or
 * deadline, an Israel-day conversion across midnight UTC.
 */

const W = holidayWindow("2026-12-05"); // Hanukkah 2026 first day
const ev = (id, day) => ({ id, title: `ev ${id}`, event_date: day, producer_name: "משק" });

describe("holidayWindow", () => {
  it("runs 21 days before to 8 days after", () => {
    expect(W).toEqual({ from: "2026-11-14", to: "2026-12-13" });
  });
});

describe("groupBuyDay", () => {
  it("reads pickup start first, as an Israel day", () => {
    // 22:30 UTC on 4/12 is already 5/12 in Israel (UTC+2).
    expect(groupBuyDay({ pickup_starts_at: "2026-12-04T22:30:00", deadline: "2026-12-01T10:00:00" })).toBe("2026-12-05");
  });
  it("falls back to the deadline", () => {
    expect(groupBuyDay({ pickup_starts_at: null, deadline: "2026-12-01T10:00:00" })).toBe("2026-12-01");
  });
  it("is null with neither", () => {
    expect(groupBuyDay({})).toBeNull();
  });
});

describe("pickHolidayOffers", () => {
  it("returns nothing when no item falls in the window", () => {
    expect(pickHolidayOffers([ev("a", "2026-10-01")], [], W, "2026-11-01")).toEqual([]);
  });

  it("returns one event inside the window with its link", () => {
    const rows = pickHolidayOffers([ev("a", "2026-12-06")], [], W, "2026-12-01");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "event", href: "/events/a", day: "2026-12-06" });
  });

  it("keeps both window edges and drops the days outside them", () => {
    const rows = pickHolidayOffers(
      [ev("from", "2026-11-14"), ev("to", "2026-12-13"), ev("before", "2026-11-13"), ev("after", "2026-12-14")],
      [], W, "2026-11-01",
    );
    expect(rows.map((r) => r.id)).toEqual(["from", "to"]);
  });

  it("drops what is already past today", () => {
    const rows = pickHolidayOffers([ev("past", "2026-12-02"), ev("next", "2026-12-09")], [], W, "2026-12-08");
    expect(rows.map((r) => r.id)).toEqual(["next"]);
  });

  it("mixes events and group buys soonest first, capped", () => {
    const events = Array.from({ length: 5 }, (_, i) => ev(`e${i}`, `2026-12-0${i + 3}`));
    const gbs = [
      { id: "g1", title: "שמן זית", producer_name: "בית בד", deadline: "2026-12-02T10:00:00" },
      { id: "g2", title: "סופגניות", producer_name: "מאפייה", pickup_starts_at: "2026-12-10T08:00:00" },
    ];
    const rows = pickHolidayOffers(events, gbs, W, "2026-12-01");
    expect(rows).toHaveLength(OFFERS_MAX);
    expect(rows[0]).toMatchObject({ kind: "group_buy", id: "g1", href: "/group-buys/g1" });
    expect(rows.map((r) => r.day)).toEqual([...rows.map((r) => r.day)].sort());
    expect(rows.some((r) => r.id === "g2")).toBe(false); // the 7th, cut by the cap
  });
});
