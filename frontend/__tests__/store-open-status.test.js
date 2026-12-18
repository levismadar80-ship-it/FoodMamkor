/**
 * MEH-4622 — storeOpenStatus: the shop's open / closing soon / closed line for
 * the business picked on the phone map. Real clock math, pinned moments
 * (Israel is UTC+2 in December).
 */
import { describe, it, expect } from "vitest";
import { parseHours } from "@/lib/hours";
import { storeOpenStatus } from "@/lib/store-open-status";

// Thursday 10 Dec 2026.
const at = (hhmm) => new Date(`2026-12-10T${hhmm}:00+02:00`);
const shop = (hours, over = {}) => ({ id: 1, name: "חנות", opening_hours: hours, ...over });
const WEEK = "Sun-Thu 09:00-19:00, Fri 08:00-14:00";

describe("storeOpenStatus", () => {
  it("open, more than an hour left: open until the closing time", () => {
    expect(storeOpenStatus(shop(WEEK), at("10:00"))).toEqual({ kind: "open", until: "19:00" });
  });

  it("the last hour: closing soon", () => {
    expect(storeOpenStatus(shop(WEEK), at("18:15"))).toEqual({ kind: "closing_soon", until: "19:00" });
  });

  it("before opening today: opens today", () => {
    expect(storeOpenStatus(shop(WEEK), at("07:30"))).toEqual({ kind: "closed", when: "today", time: "09:00" });
  });

  it("after closing, open tomorrow: opens tomorrow", () => {
    expect(storeOpenStatus(shop(WEEK), at("20:00"))).toEqual({ kind: "closed", when: "tomorrow", time: "08:00" });
  });

  it("after closing, next open day is later in the week: names the day", () => {
    expect(storeOpenStatus(shop("Sun 09:00-12:00"), at("20:00"))).toEqual({
      kind: "closed",
      when: "day",
      dayKey: "sun",
      time: "09:00",
    });
  });

  it("a one-day-a-week shop after today's closing is not «today»: next week", () => {
    expect(storeOpenStatus(shop("Thu 09:00-12:00"), at("13:00"))).toEqual({
      kind: "closed",
      when: "next_week",
      dayKey: "thu",
      time: "09:00",
    });
  });

  it("the primary location's hours win over the business column", () => {
    const p = shop(WEEK, { locations: [{ is_primary: true, opening_hours: "Thu 09:00-11:00" }] });
    expect(storeOpenStatus(p, at("10:30"))).toEqual({ kind: "closing_soon", until: "11:00" });
  });

  it("nothing to say: no hours, unreadable hours, vacation, not open yet", () => {
    expect(storeOpenStatus(shop(null), at("10:00"))).toBeNull();
    expect(storeOpenStatus(shop("בתיאום טלפוני"), at("10:00"))).toBeNull();
    expect(storeOpenStatus(shop(WEEK, { availability_state: "on_vacation" }), at("10:00"))).toBeNull();
    expect(storeOpenStatus(shop(WEEK, { opening_date: "2027-01-01" }), at("10:00"))).toBeNull();
    expect(storeOpenStatus(null, at("10:00"))).toBeNull();
    expect(storeOpenStatus(shop(WEEK, { has_physical_location: false }), at("10:00"))).toBeNull();
    expect(storeOpenStatus(shop(WEEK, { by_arrangement: true }), at("10:00"))).toBeNull();
  });
});

// Review 12/12 (Sapir's release review): three cases the first version got wrong.
describe("storeOpenStatus — past midnight, 24/7 and the tapped pin (review 12/12)", () => {
  it("open until midnight reads open all evening, closing soon only in the last hour", () => {
    expect(storeOpenStatus(shop("Sun-Sat 18:00-00:00"), at("20:00"))).toEqual({ kind: "open", until: "00:00" });
    expect(storeOpenStatus(shop("Sun-Sat 18:00-24:00"), at("20:00"))).toEqual({ kind: "open", until: "00:00" });
    expect(storeOpenStatus(shop("Sun-Sat 18:00-00:00"), at("23:30"))).toEqual({ kind: "closing_soon", until: "00:00" });
  });

  it("a range past midnight is open after midnight, into the next day", () => {
    expect(storeOpenStatus(shop("Thu 18:00-02:00"), at("23:30"))).toEqual({ kind: "open", until: "02:00" });
    // Friday 01:30, still Thursday night's opening.
    expect(storeOpenStatus(shop("Thu 18:00-02:00"), new Date("2026-12-11T01:30:00+02:00"))).toEqual({
      kind: "closing_soon",
      until: "02:00",
    });
  });

  it("24/7 is open with no closing time, never «closing soon»", () => {
    expect(storeOpenStatus(shop("Sun-Sat 00:00-24:00"), at("23:30"))).toEqual({ kind: "open", until: null });
  });

  it("a market stand or pickup pin reads its own hours, not the shop's", () => {
    const p = shop(WEEK); // the shop is open Thursday 09:00-19:00
    const stall = { kind: "market_stand", opening_hours: "Fri 08:00-13:00" };
    expect(storeOpenStatus(p, at("10:00"), stall)).toEqual({ kind: "closed", when: "tomorrow", time: "08:00" });
    expect(storeOpenStatus(p, at("10:00"), { kind: "pickup", opening_hours: null })).toBeNull();
    expect(storeOpenStatus(p, at("10:00"), { kind: "branch" })).toEqual({ kind: "open", until: "19:00" });
  });
});

describe("weekly boundary, Jerusalem DST and missing pin hours", () => {
  it("carries Saturday into Sunday in Jerusalem summer time, with a strict closing boundary", () => {
    const p = shop("Sat 22:00-02:00, Sun 02:00-03:00");
    // Saturday 22:30 UTC = Sunday 01:30 in Israel in July.
    expect(storeOpenStatus(p, new Date("2026-07-11T22:30:00Z"))).toEqual({ kind: "open", until: "03:00" });
    expect(storeOpenStatus(p, new Date("2026-07-11T23:00:00Z"))).toEqual({ kind: "closing_soon", until: "03:00" });
    expect(storeOpenStatus(p, new Date("2026-07-12T00:00:00Z"))).toMatchObject({ kind: "closed" });
  });

  it("does not infer hours for pickup or market pins with missing or blank schedules", () => {
    const p = shop(WEEK);
    for (const pin of [{ kind: "pickup" }, { kind: "market_stand", opening_hours: " " }]) {
      expect(storeOpenStatus(p, at("10:00"), pin)).toBeNull();
    }
    expect(storeOpenStatus(p, at("10:00"), null)).toEqual({ kind: "open", until: "19:00" });
  });
});

describe("overnight owner text and malformed clock ranges", () => {
  it("reads a Hebrew overnight schedule without changing the legacy parser mode", () => {
    const hours = "ה׳ 18:00-02:00";
    expect(parseHours(hours)).toBeNull();
    expect(storeOpenStatus(shop(hours), at("23:30"))).toEqual({ kind: "open", until: "02:00" });
  });

  it("does not treat equal or invalid clock times as confirmed opening hours", () => {
    for (const hours of ["Thu 18:00-18:00", "Thu 99:30-02:00", "Thu 18:60-02:00", "Thu 24:00-02:00"]) {
      expect(storeOpenStatus(shop(hours), at("23:30"))).toBeNull();
    }
  });

  it("joins every overlapping interval after the Saturday/Sunday boundary", () => {
    const p = shop("Sat 22:00-04:00, Sun 00:00-01:00 02:00-05:00");
    expect(storeOpenStatus(p, new Date("2026-12-13T01:30:00+02:00"))).toEqual({ kind: "open", until: "05:00" });
  });
});
