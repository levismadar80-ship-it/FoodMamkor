import { describe, expect, it } from "vitest";
import {
  bagType,
  filterBags,
  filterCounts,
  setDay,
  toggleFilter,
} from "@/lib/rescue-filters";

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
      [...setDay(new Set(["today", "kosher"]), "tomorrow")].sort(),
    ).toEqual(["kosher", "tomorrow"]);
    expect([...setDay(new Set(["today", "kosher"]), "all")]).toEqual([
      "kosher",
    ]);
  });
});
