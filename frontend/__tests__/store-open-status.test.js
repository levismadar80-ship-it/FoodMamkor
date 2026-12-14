/**
 * MEH-4622 — storeOpenStatus: the shop's open / closing soon / closed line for
 * the business picked on the phone map. Real clock math, pinned moments
 * (Israel is UTC+2 in December).
 */
import { describe, it, expect } from "vitest";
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
