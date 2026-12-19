// MEH-4615: the groups of /categories («כל הקטגוריות»), as a pure function.
import { describe, expect, it } from "vitest";
import { buildCategoryGroups, CATEGORY_GROUP_ORDER, UNGROUPED_KEY } from "@/lib/categories-page";
import { REGION_PAGE_MIN } from "@/lib/region-pages";

// Shaped like GET /categories (CategoryOut: id, name, slug), ordered by id.
const CATEGORIES = [
  { id: 1, name: "בשר", slug: "meat" },
  { id: 2, name: "מוצרי חלב", slug: "dairy" },
  { id: 3, name: "ביצים", slug: "eggs" },
  { id: 4, name: "לחמים ואפייה", slug: "bread" },
  { id: 5, name: "שמן זית", slug: "oil" },
  { id: 6, name: "ירקות", slug: "veg" },
  { id: 17, name: "דבש", slug: "honey" },
  { id: 21, name: "עוגות וקינוחים", slug: "cakes-desserts" },
  { id: 30, name: "קטגוריה חדשה", slug: "new-admin-thing" },
];

const keys = (groups) => groups.map((g) => g.key);
const slugs = (group) => group.tiles.map((t) => t.category.slug);

describe("buildCategoryGroups", () => {
  it("hides a category with 0 businesses, and a group left with none", () => {
    const groups = buildCategoryGroups(CATEGORIES, { 1: 0, 6: 2 });
    expect(keys(groups)).toEqual(["produce"]);
    expect(slugs(groups[0])).toEqual(["veg"]);
  });

  it("returns no group when no category has a business (the page's empty line)", () => {
    expect(buildCategoryGroups(CATEGORIES, {})).toEqual([]);
    expect(buildCategoryGroups([], { 1: 9 })).toEqual([]);
    expect(buildCategoryGroups(null, null)).toEqual([]);
  });

  it(`links a category with ${REGION_PAGE_MIN}+ businesses to its own page, a smaller one to the filtered list`, () => {
    const groups = buildCategoryGroups(CATEGORIES, { 5: REGION_PAGE_MIN, 17: REGION_PAGE_MIN - 1 });
    const pantry = groups.find((g) => g.key === "pantry");
    expect(pantry.tiles.map((t) => [t.category.slug, t.total, t.href])).toEqual([
      ["oil", REGION_PAGE_MIN, "/producers/oil"],
      ["honey", REGION_PAGE_MIN - 1, "/producers?category=17"],
    ]);
  });

  it("orders the groups as the chip row does, whatever order the API sent", () => {
    const totals = { 1: 1, 2: 1, 4: 1, 5: 1, 6: 1 };
    const groups = buildCategoryGroups([...CATEGORIES].reverse(), totals);
    expect(keys(groups)).toEqual(["meat", "produce", "dairy", "bread", "pantry"]);
    expect(CATEGORY_GROUP_ORDER).toEqual(["meat", "produce", "dairy", "bread", "pantry", "care"]);
  });

  it("puts the fullest category first inside a group, a tie in API order", () => {
    const dairy = buildCategoryGroups(CATEGORIES, { 2: 3, 3: 7 })[0];
    expect(slugs(dairy)).toEqual(["eggs", "dairy"]);
    const bread = buildCategoryGroups(CATEGORIES, { 4: 2, 21: 2 })[0];
    expect(slugs(bread)).toEqual(["bread", "cakes-desserts"]);
  });

  it("puts a category the taxonomy does not know yet in a last group of its own", () => {
    const groups = buildCategoryGroups(CATEGORIES, { 30: 1, 1: 1 });
    expect(keys(groups)).toEqual(["meat", UNGROUPED_KEY]);
    expect(groups[1].tiles[0].href).toBe("/producers?category=30");
  });
});
