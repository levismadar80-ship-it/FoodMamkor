// MEH-4467: the counts behind every category, region and cell page, taken from
// one catalog. They replaced the server's own `?category=&cities=` counts, so
// they must answer as the server does (backend _located_in_city_condition).
import { describe, expect, it } from "vitest";
import { countCatalog } from "@/lib/catalog-counts";
import { REGION_KEYS } from "@/lib/region-pages";

const business = (city, ids = [], branches = []) => ({
  city,
  categories: ids.map((id) => ({ id })),
  locations: branches.map((town) => ({ city: town })),
});

describe("countCatalog", () => {
  it("counts a business once per category, region and cell, by its town or any branch", () => {
    const counts = countCatalog([
      business("חיפה", [7, 9]),
      business("תל אביב", [7], ["חיפה", "חיפה"]),
      business(null, [9]),
    ]);
    expect([counts.category(7), counts.category("7"), counts.category(9)]).toEqual([2, 2, 2]);
    expect(counts.region("haifa")).toBe(2);
    expect([counts.cell(7, "haifa"), counts.cell(9, "haifa")]).toEqual([2, 1]);
    expect([counts.category(99), counts.region("atlantis"), counts.category(undefined)]).toEqual([0, 0, 0]);
  });

  // Each pair is one place for the server's `?cities=` too: places_within.
  it.each([
    ["another spelling", "נהרייה", "נהריה"],
    ["a hyphen", "תל-אביב", "תל אביב-יפו"],
    ["a neighbourhood of the town", "יפו", "תל אביב-יפו"],
  ])("%s is in the same region", (_name, written, official) => {
    const regionsOf = (town) => REGION_KEYS.filter((key) => countCatalog([business(town)]).region(key) === 1);
    expect(regionsOf(official)).toHaveLength(1);
    expect(regionsOf(written)).toEqual(regionsOf(official));
  });
});
