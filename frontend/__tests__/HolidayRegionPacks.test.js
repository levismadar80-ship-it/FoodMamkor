/**
 * MEH-4351 — holidays come in a pack per region (country), and the site shows
 * the pack of SITE_REGION. These tests run the real functions of
 * lib/holidays.js against Israel and against a second, test-only region, to
 * show that adding a country is adding a pack, with no change to the callers.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import he from "../messages/he.json";
import en from "../messages/en.json";
import {
  HOLIDAYS,
  HOLIDAY_PACKS,
  holidaysOn,
  getActiveHoliday,
  getUpcomingHoliday,
  holidayEveDays,
  regionToday,
} from "@/lib/holidays";
import { REGIONS, SITE_REGION } from "@/lib/site-region";
import { israelToday } from "@/lib/israel-date";

// A region whose clock is far from Israel's, with one holiday on a fixed
// Gregorian date: nothing about it comes from the Hebrew calendar.
const TEST_REGION = "ZZ";
const HARVEST = { start: "2026-11-19", end: "2026-11-20" };
const TEST_PACK = {
  datesOn: () => ({ zz_harvest: HARVEST }),
  eveDays: () => 1,
  meta: { zz_harvest: { icon: "Leaf", searchParams: { q: "harvest" }, categorySlug: "fruit", color: "#15803D" } },
};

describe("the site pack (MEH-4351)", () => {
  it("the site serves Israel, and HOLIDAYS is the Israeli pack", () => {
    expect(SITE_REGION).toBe("IL");
    expect(HOLIDAYS).toBe(HOLIDAY_PACKS.IL.meta);
    expect(Object.keys(HOLIDAYS)).toEqual([
      "rosh_hashana", "sukkot", "chanuka", "tu_bishvat", "purim", "pesach", "shavuot",
    ]);
  });

  it("no region argument means Israel, on Israel's clock", () => {
    expect(holidaysOn("2026-11-20")).toEqual(holidaysOn("2026-11-20", "IL"));
    const at = new Date("2026-11-19T22:30:00Z"); // 00:30 on the 20th in Israel
    expect(regionToday(undefined, at)).toBe(israelToday(at));
    expect(regionToday(undefined, at)).toBe("2026-11-20");
  });

  it("eve days come from the pack that holds the key", () => {
    expect(holidayEveDays("rosh_hashana")).toBe(1);
    expect(holidayEveDays("chanuka")).toBe(0);
    expect(holidayEveDays("no_such_holiday")).toBe(0);
  });
});

describe("a region with no pack shows no holidays, and never throws", () => {
  it("unknown region → empty table, no active or upcoming holiday", () => {
    const day = new Date("2026-12-06T10:00:00Z"); // Chanuka week in Israel
    expect(getActiveHoliday(null, day)?.key).toBe("chanuka"); // control: IL has one
    expect(holidaysOn("2026-12-06", "QQ")).toEqual({});
    expect(getActiveHoliday(null, day, "QQ")).toBeNull();
    expect(getActiveHoliday("chanuka", day, "QQ")).toBeNull();
    expect(getUpcomingHoliday(28, day, "QQ")).toBeNull();
  });
});

describe("a second region works through the same functions", () => {
  beforeEach(() => {
    REGIONS[TEST_REGION] = { timeZone: "America/New_York" };
    HOLIDAY_PACKS[TEST_REGION] = TEST_PACK;
  });
  afterEach(() => {
    delete REGIONS[TEST_REGION];
    delete HOLIDAY_PACKS[TEST_REGION];
  });

  it("lists the region's own holidays with their meta", () => {
    expect(holidaysOn("2026-11-01", TEST_REGION)).toEqual({ zz_harvest: { ...TEST_PACK.meta.zz_harvest, ...HARVEST } });
    expect(holidayEveDays("zz_harvest", TEST_REGION)).toBe(1);
    // …and the site's table is untouched by it.
    expect(holidaysOn("2026-11-01").zz_harvest).toBeUndefined();
  });

  it("counts the window on the region's clock, not Israel's", () => {
    // 2026-11-21 03:00 UTC: already the 21st in Israel, still the 20th in New York.
    const at = new Date("2026-11-21T03:00:00Z");
    expect(israelToday(at)).toBe("2026-11-21");
    expect(regionToday(TEST_REGION, at)).toBe("2026-11-20");
    expect(getActiveHoliday(null, at, TEST_REGION)).toMatchObject({ key: "zz_harvest", upcoming: false });
    // Four hours later it is the 21st in New York too, and the holiday is over.
    expect(getActiveHoliday(null, new Date("2026-11-21T07:00:00Z"), TEST_REGION)).toBeNull();
  });

  it("opens 21 days ahead and counts down for the owner's hint", () => {
    const at = new Date("2026-10-29T16:00:00Z"); // 29/10 in New York, 21 days before the 19th
    expect(getActiveHoliday(null, at, TEST_REGION)).toMatchObject({ key: "zz_harvest", upcoming: true });
    expect(getActiveHoliday(null, new Date("2026-10-28T16:00:00Z"), TEST_REGION)).toBeNull();
    expect(getUpcomingHoliday(28, at, TEST_REGION)).toMatchObject({ key: "zz_harvest", daysUntil: 21 });
  });

  it("an override key from another region's pack is ignored", () => {
    const at = new Date("2026-11-20T16:00:00Z");
    expect(getActiveHoliday("chanuka", at, TEST_REGION)?.key).toBe("zz_harvest");
    expect(getActiveHoliday("zz_harvest", at)?.key).toBe("chanuka"); // the ZZ key is not IL's: Israel's own date wins
  });
});

describe("every holiday of every pack has its words (MEH-4351)", () => {
  const keys = Object.values(HOLIDAY_PACKS).flatMap((p) => Object.keys(p.meta));

  it("keys are unique across packs", () => {
    expect(new Set(keys).size).toBe(keys.length);
  });

  it.each([["he", he], ["en", en]])("%s has the holiday copy and the admin label for each", (_l, msgs) => {
    for (const k of keys) {
      expect(msgs.holidays[k]?.name, `holidays.${k}.name`).toBeTruthy();
      expect(msgs.admin.settings.fields[`holiday_${k}`], `admin.settings.fields.holiday_${k}`).toBeTruthy();
    }
  });
});
