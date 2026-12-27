import { describe, expect, it } from "vitest";
import {
  bagType,
  filterBags,
  filterCounts,
  pickOne,
  toggleFilter,
} from "@/lib/rescue-filters";
import HOURS_CASES from "../../tests/fixtures/rescue_pickup_hours_cases.json";

const bag = (id, date, producer) => ({ id, date, producer });
const ROWS = [
  bag("a", "T", { kosher_verified: true, category_slug: "bread" }),
  bag("b", "T", { vegan_all: true, category_slug: "veg" }),
  bag("c", "M", {
    kosher_verified: true,
    vegan_all: true,
    category_slug: "prepared",
  }),
  bag("d", "M", { category_slug: "care" }),
];
const dayOf = (o) => (o.date === "T" ? "today" : "tomorrow");
const NOW = new Date("2027-01-05T06:00:00Z");
const ids = (rows) => rows.map((r) => r.id).join("");

describe("rescue filters", () => {
  it("no chip lets every bag through", () => {
    expect(ids(filterBags(ROWS, new Set(), dayOf, NOW))).toBe("abcd");
  });

  it("OR inside a group, AND across groups", () => {
    expect(ids(filterBags(ROWS, new Set(["today", "tomorrow"]), dayOf, NOW))).toBe(
      "abcd",
    );
    expect(ids(filterBags(ROWS, new Set(["bakery", "produce"]), dayOf, NOW))).toBe(
      "ab",
    );
    expect(ids(filterBags(ROWS, new Set(["kosher", "vegan"]), dayOf, NOW))).toBe(
      "c",
    );
    expect(ids(filterBags(ROWS, new Set(["tomorrow", "kosher"]), dayOf, NOW))).toBe(
      "c",
    );
  });

  it("a chip counts what tapping it would show, given the other groups", () => {
    const none = filterCounts(ROWS, new Set(), dayOf, NOW);
    expect(none).toMatchObject({
      today: 2,
      tomorrow: 2,
      kosher: 2,
      vegan: 2,
      meal: 1,
      bakery: 1,
      deli: 0,
      produce: 1,
    });
    // With «היום» picked, «ארוחות» (tomorrow only) would empty the list.
    const today = filterCounts(ROWS, new Set(["today"]), dayOf, NOW);
    expect(today.meal).toBe(0);
    expect(today.bakery).toBe(1);
    // Its own group is replaced, not intersected: «מחר» still counts 2.
    expect(today.tomorrow).toBe(2);
  });

  it("kosher is the server's verified flag only", () => {
    const freeText = [bag("x", "T", { kosher: "כשר" })];
    expect(filterBags(freeText, new Set(["kosher"]), dayOf, NOW)).toHaveLength(0);
  });

  it("an unknown category has no type", () => {
    expect(bagType(ROWS[3])).toBeNull();
    expect(bagType({ producer: {} })).toBeNull();
  });

  it("«הכל» clears, a chip toggles", () => {
    expect([...toggleFilter(new Set(["kosher"]), "all")]).toEqual([]);
    expect([...toggleFilter(new Set(["kosher"]), "kosher")]).toEqual([]);
    expect([...toggleFilter(new Set(), "vegan")]).toEqual(["vegan"]);
  });

  it("the day is one choice: picking one replaces the other, «all» clears it", () => {
    expect(
      [...pickOne(new Set(["today", "kosher"]), "day", "tomorrow")].sort(),
    ).toEqual(["kosher", "tomorrow"]);
    expect([...pickOne(new Set(["today", "kosher"]), "day", "all")]).toEqual([
      "kosher",
    ]);
  });

  // The assistant's search is held to the same cases (test_meh2109_mcp_activities.py).
  it.each([
    ...HOURS_CASES,
    { name: "no window", now: NOW.toISOString(), days: [], ranges: [] },
  ])("pickup hours in Israel time: $name", ({ now, days, start, end, ranges }) => {
    const row = { ...bag("a", "T", {}), pickup_start: start, pickup_end: end };
    const matched = ["until_12", "12_to_16", "16_to_20", "from_20"].filter(
      (key) => filterBags([row], new Set([...days, key]), dayOf, new Date(now)).length === 1,
    );
    expect(matched).toEqual(ranges);
  });

  it("a day's count reads the hours on that day, not on the one picked now", () => {
    const [start, end] = ["2027-01-06T07:00:00Z", "2027-01-06T10:00:00Z"]; // tomorrow, 09:00-12:00
    const rows = [{ ...bag("a", "M", {}), pickup_start: start, pickup_end: end }];
    const counts = filterCounts(rows, new Set(["today", "until_12"]), dayOf, NOW);
    expect([counts.today, counts.tomorrow]).toEqual([0, 1]);
  });

  it("hours are one choice, beside the day", () => {
    expect([...pickOne(new Set(["today", "until_12"]), "hours", "from_20")]).toEqual(["today", "from_20"]);
  });
});
