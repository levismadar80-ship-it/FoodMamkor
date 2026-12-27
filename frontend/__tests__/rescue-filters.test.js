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
const ids = (rows) => rows.map((r) => r.id).join("");

describe("rescue filters", () => {
  it("no chip lets every bag through", () => {
    expect(ids(filterBags(ROWS, new Set(), dayOf))).toBe("abcd");
  });

  it("OR inside a group, AND across groups", () => {
    expect(ids(filterBags(ROWS, new Set(["today", "tomorrow"]), dayOf))).toBe(
      "abcd",
    );
    expect(ids(filterBags(ROWS, new Set(["bakery", "produce"]), dayOf))).toBe(
      "ab",
    );
    expect(ids(filterBags(ROWS, new Set(["kosher", "vegan"]), dayOf))).toBe(
      "c",
    );
    expect(ids(filterBags(ROWS, new Set(["tomorrow", "kosher"]), dayOf))).toBe(
      "c",
    );
  });

  it("a chip counts what tapping it would show, given the other groups", () => {
    const none = filterCounts(ROWS, new Set(), dayOf);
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
    const today = filterCounts(ROWS, new Set(["today"]), dayOf);
    expect(today.meal).toBe(0);
    expect(today.bakery).toBe(1);
    // Its own group is replaced, not intersected: «מחר» still counts 2.
    expect(today.tomorrow).toBe(2);
  });

  it("kosher is the server's verified flag only", () => {
    const freeText = [bag("x", "T", { kosher: "כשר" })];
    expect(filterBags(freeText, new Set(["kosher"]), dayOf)).toHaveLength(0);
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
    ...HOURS_CASES.map((c) => [c.name, { ...bag("a", "T", {}), pickup_start: c.start, pickup_end: c.end }, c.ranges]),
    ["no window", bag("f", "T", {}), []],
  ])("pickup hours in Israel time: %s", (_name, row, expected) => {
    const matched = ["until_12", "12_to_16", "16_to_20", "from_20"].filter(
      (key) => filterBags([row], new Set([key]), dayOf).length === 1,
    );
    expect(matched).toEqual(expected);
  });

  it("hours are one choice, beside the day", () => {
    expect([...pickOne(new Set(["today", "until_12"]), "hours", "from_20")]).toEqual(["today", "from_20"]);
  });
});
