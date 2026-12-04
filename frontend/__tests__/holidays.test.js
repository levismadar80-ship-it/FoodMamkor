/**
 * MEH-2263 → MEH-3017 — the holiday calendar is a single source, and since
 * MEH-3017 its dates are COMPUTED from the Hebrew calendar. The expected dates
 * below are typed by hand from outside the code (5787 from the MEH-2263
 * anchors, 5788 from the published 2027–28 calendar), so they check the
 * computation instead of repeating it. Convention: `start` = the eve (erev),
 * `end` = the last festival day; both inclusive.
 *
 * Anchors, from MEH-2263: ערב ר"ה 11/09 · ר"ה 12–13/09 · ערב כיפור 20/09 ·
 * כיפור 21/09 · ערב סוכות 25/09 · סוכות 26/09 · הושענא רבא 02/10 ·
 * שמחת תורה 03/10 · חנוכה 05–12/12 · פורים 23/03/27 · ערב פסח 21/04/27 ·
 * פסח 22/04 + 28/04 · שבועות 11/06/27. Tu Bishvat is not in the card's list
 * and is derived from the same chain: 25 Kislev = 05/12 → 1 Tevet = 11/12
 * (Kislev has 30 days in 5787) → 1 Shevat = 09/01/27 → 15 Shevat = 23/01/27.
 * Purim (MEH-4283): 5787 is a leap year, so it is 14 Adar II = 23/03/27, the
 * anchor above. 5788 is not: 14 Adar = 12/03/28, which is 30 days before
 * 15 Nisan (11/04/28), as 14 Adar always is.
 */
import { describe, it, expect } from "vitest";
import { HOLIDAYS, holidaysOn, getActiveHoliday, getUpcomingHoliday } from "@/lib/holidays";

const EXPECTED_5787 = {
  rosh_hashana: { start: "2026-09-11", end: "2026-09-13" },
  sukkot: { start: "2026-09-25", end: "2026-10-03" },
  chanuka: { start: "2026-12-05", end: "2026-12-12" },
  tu_bishvat: { start: "2027-01-23", end: "2027-01-23" },
  purim: { start: "2027-03-23", end: "2027-03-23" },
  pesach: { start: "2027-04-21", end: "2027-04-28" },
  shavuot: { start: "2027-06-10", end: "2027-06-11" },
};

// 5788, typed by hand from the calendar, not from this module: ר"ה 02–03/10/27 ·
// סוכות 16/10 · שמחת תורה 23/10 · חנוכה 25/12/27–01/01/28 · פסח 11/04/28 +
// 17/04 · שבועות 31/05/28. ט״ו בשבט = 12/02/28: first typed as 22/01 (wrong),
// then checked independently — Intl reads 2028-01-22 as 23 Tevet and
// 2028-02-12 as 15 Shevat, and Pesach − 59 days gives the same day.
const EXPECTED_5788 = {
  rosh_hashana: { start: "2027-10-01", end: "2027-10-03" },
  sukkot: { start: "2027-10-15", end: "2027-10-23" },
  chanuka: { start: "2027-12-25", end: "2028-01-01" },
  tu_bishvat: { start: "2028-02-12", end: "2028-02-12" },
  purim: { start: "2028-03-12", end: "2028-03-12" },
  pesach: { start: "2028-04-10", end: "2028-04-17" },
  shavuot: { start: "2028-05-30", end: "2028-05-31" },
};

const datesOf = (table) =>
  Object.fromEntries(Object.entries(table).map(([k, h]) => [k, { start: h.start, end: h.end }]));

// IDT (+03:00) — Israel summer time, correct for the September dates below.
// Do NOT reuse for winter dates (Chanuka, Tu Bishvat): those are IST (+02:00).
const israelNoon = (isoDay) => new Date(`${isoDay}T12:00:00+03:00`);

describe("holidays.js — computed dates (MEH-2263, MEH-3017)", () => {
  it("covers exactly the seven entries this test pins — no silent additions", () => {
    expect(Object.keys(HOLIDAYS).sort()).toEqual(Object.keys(EXPECTED_5787).sort());
  });

  it("in November 2026 the table is 5787, matching the hand-typed dates", () => {
    expect(datesOf(holidaysOn("2026-11-14"))).toEqual(EXPECTED_5787);
  });

  it("after Shavuot 5787 the table is 5788, matching the published calendar", () => {
    expect(datesOf(holidaysOn("2027-06-12"))).toEqual(EXPECTED_5788);
  });

  it("the year turns over the day after Shavuot ends, not before", () => {
    expect(holidaysOn("2027-06-11").shavuot.end).toBe("2027-06-11");
    expect(holidaysOn("2027-06-12").shavuot.end).toBe("2028-05-31");
  });

  it("every icon, colour and search term survives the computation", () => {
    const t = holidaysOn("2026-11-14");
    expect(t.pesach).toMatchObject({ icon: "Sparkle", searchParams: { q: "כשר לפסח" } });
    expect(t.chanuka).toMatchObject({ icon: "Flame", color: "#1D4ED8" });
  });

  it("rosh_hashana does not sit on Yom Kippur (20–22/09), and every date is ISO and ordered", () => {
    for (const [key, h] of Object.entries(holidaysOn("2026-09-01"))) {
      expect(h.start, key).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(h.end, key).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(h.start <= h.end, `${key}: start after end`).toBe(true);
    }
    const rh = holidaysOn("2026-09-01").rosh_hashana.start;
    expect(rh >= "2026-09-20" && rh <= "2026-09-22").toBe(false);
  });
});

describe("holiday banner — frozen clock (MEH-2263)", () => {
  it("fires for rosh_hashana on the eve, 2026-09-11", () => {
    const h = getActiveHoliday(null, israelNoon("2026-09-11"));
    expect(h?.key).toBe("rosh_hashana");
    expect(h?.upcoming).toBe(false);
  });

  it("is already announcing rosh_hashana six days ahead — on 2026-09-05 it is upcoming", () => {
    const h = getActiveHoliday(null, israelNoon("2026-09-05"));
    expect(h?.key).toBe("rosh_hashana");
    expect(h?.upcoming).toBe(true);
  });

  it("does NOT fire for rosh_hashana on 2026-09-20 (Yom Kippur eve)", () => {
    const h = getActiveHoliday(null, israelNoon("2026-09-20"));
    expect(h?.key).not.toBe("rosh_hashana");
  });

  it("fires for 5788 Pesach on its eve, with no one having typed 5788", () => {
    const h = getActiveHoliday(null, new Date("2028-04-10T12:00:00+03:00"));
    expect(h?.key).toBe("pesach");
    expect(h?.upcoming).toBe(false);
  });

  it("the dashboard's 14-day hint counts down to the eve of rosh_hashana", () => {
    const h = getUpcomingHoliday(undefined, israelNoon("2026-09-05"));
    expect(h?.key).toBe("rosh_hashana");
    expect(h?.daysUntil).toBe(6);
  });
});

// MEH-4051: the category each holiday's homepage shelf lists. The slugs are
// backend/app/services/category_slug.py NAME_TO_SLUG values; a typo here would
// leave the shelf with only its free-text fill.
describe("categorySlug per holiday (MEH-4051)", () => {
  const SEEDED_SLUGS = ["meat", "dairy", "eggs", "bread", "oil", "veg", "fruit", "ferments", "prepared", "herbs", "care", "cosmetics", "candles", "drinks", "spices", "chocolate", "honey", "fish"];
  it("maps each holiday to its category, and pesach to none", () => {
    const got = Object.fromEntries(Object.entries(HOLIDAYS).map(([k, h]) => [k, h.categorySlug ?? null]));
    expect(got).toEqual({ rosh_hashana: "honey", sukkot: "fruit", chanuka: "oil", tu_bishvat: "fruit", purim: "chocolate", pesach: null, shavuot: "dairy" });
    for (const slug of Object.values(got).filter(Boolean)) expect(SEEDED_SLUGS).toContain(slug);
  });
  it("getActiveHoliday carries the slug through", () => {
    expect(getActiveHoliday("chanuka").categorySlug).toBe("oil");
  });
});

// MEH-4283: the shelf opens three weeks before a holiday, the owner's hint
// four. Winter dates, so Israel is +02:00.
describe("three-week window (MEH-4283)", () => {
  const israelWinterNoon = (isoDay) => new Date(`${isoDay}T12:00:00+02:00`);
  it("announces Tu BiShvat (23/01/27) on 02/01/27, 21 days ahead, and not on 01/01/27", () => {
    expect(getActiveHoliday(null, israelWinterNoon("2027-01-02"))).toMatchObject({ key: "tu_bishvat", upcoming: true });
    expect(getActiveHoliday(null, israelWinterNoon("2027-01-01"))?.key).not.toBe("tu_bishvat");
  });
  it("announces Purim (23/03/27) on 02/03/27 and not on 01/03/27", () => {
    expect(getActiveHoliday(null, israelWinterNoon("2027-03-02"))).toMatchObject({ key: "purim", upcoming: true });
    expect(getActiveHoliday(null, israelWinterNoon("2027-03-01"))).toBeNull();
  });
  it("the owner's hint reaches Purim 28 days ahead, a week before the shelf", () => {
    expect(getUpcomingHoliday(undefined, israelWinterNoon("2027-02-23"))).toMatchObject({ key: "purim", daysUntil: 28 });
  });
  it("the one overlap, Rosh Hashana → Sukkot: Rosh Hashana until it ends, then Sukkot as upcoming", () => {
    expect(getActiveHoliday(null, israelNoon("2026-09-12"))?.key).toBe("rosh_hashana");
    expect(getActiveHoliday(null, israelNoon("2026-09-14"))).toMatchObject({ key: "sukkot", upcoming: true });
  });
  it("Purim has its words, its icon and its shelf category", () => {
    expect(getActiveHoliday("purim")).toMatchObject({ icon: "Gift", categorySlug: "chocolate", searchParams: { q: "משלוח מנות" } });
  });
});
