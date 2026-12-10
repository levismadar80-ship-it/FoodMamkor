// MEH-2783 — every canonical category has exactly one /map category group.
// Before: 4 groups covered 7 of the 18 canonical categories, so honey, oils,
// eggs, soaps… had no chip. Shown red against the 4-group CATEGORY_CHIPS.
//
// The canonical list is read from the REAL backend table
// (backend/app/services/category_slug.py NAME_TO_SLUG), never a copy.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { CATEGORY_CHIPS, resolveCategoryIds, withResolvedIcons } from "@/lib/map-chips";
import { resolveCategoryGlyph } from "@/lib/category-registry";

const SRC = fs.readFileSync(
  path.resolve(__dirname, "../../backend/app/services/category_slug.py"),
  "utf8",
);
const block = SRC.slice(SRC.indexOf("NAME_TO_SLUG = {"), SRC.indexOf("}", SRC.indexOf("NAME_TO_SLUG = {")));
const CANON = [...block.matchAll(/"([^"]+)":\s*"([a-z_]+)"/g)].map((m) => ({ name: m[1], slug: m[2] }));
const DB = CANON.map((c, i) => ({ id: i + 1, ...c }));
const groups = CATEGORY_CHIPS.filter((c) => c.slugs);

describe("MEH-2783 category groups cover the taxonomy", () => {
  it("control: the parser read the real table", () => {
    expect(CANON.length).toBeGreaterThanOrEqual(18);
    // Exact parity with the block: every entry line parsed, none dropped.
    expect(CANON.length).toBe(block.split("\n").filter((l) => /^\s+"/.test(l)).length);
    expect(CANON).toContainEqual({ name: "דבש", slug: "honey" });
  });

  it.each(CANON.map((c) => [c.name, c.slug]))("«%s» (%s) lands in exactly one group", (name) => {
    const id = DB.find((c) => c.name === name).id;
    const hits = groups.filter((g) => resolveCategoryIds(g, DB).includes(id)).map((g) => g.key);
    expect(hits).toHaveLength(1);
  });

  it("every group resolves to a real glyph once DB categories load", () => {
    for (const g of withResolvedIcons(groups, DB)) {
      expect(g.glyphSlug, g.key).toBeTruthy();
      expect(resolveCategoryGlyph(g.glyphSlug).isFallback, g.key).toBe(false);
    }
  });

  it("no DB row for an iconSlug → chip stays text-only", () => {
    const [pantry] = withResolvedIcons(groups.filter((g) => g.key === "pantry"), []);
    expect(pantry.glyphSlug).toBeUndefined();
  });
});

describe("MEH-2783 /producers row = the same groups", () => {
  it("offers a group when any of its categories is visible; selects all its ids", async () => {
    const { categoryGroupRow } = await import("@/lib/map-chips");
    const honey = DB.find((c) => c.slug === "honey");
    const row = categoryGroupRow(DB, [honey]);
    expect(row.map((g) => g.key)).toEqual(["pantry"]);
    expect(row[0].ids).toContain(String(honey.id));
    expect(row[0].ids.length).toBe(7);
  });

  it("a category no group claims (new admin row) keeps its own chip", async () => {
    const { categoryGroupRow } = await import("@/lib/map-chips");
    const stray = { id: 999, name: "x-new", slug: "x-new" };
    const row = categoryGroupRow([...DB, stray], [stray]);
    expect(row).toEqual([{ key: "999", ids: ["999"], dbCategory: stray }]);
  });

  it("a row is grouped by its slug, never its name (MEH-4467)", async () => {
    const { categoryGroupRow } = await import("@/lib/map-chips");
    const odd = { id: 777, name: "חלב", slug: "honey" }; // a dairy name, the honey slug
    const row = categoryGroupRow([odd], [odd]);
    expect(row.filter((g) => g.ids.includes("777")).map((g) => g.key)).toEqual(["pantry"]);
  });

  it("toggle: inactive → adds every id; partly active (deep link) → drops them all", async () => {
    const { toggleCategoryGroup } = await import("@/lib/map-chips");
    expect(toggleCategoryGroup(["1"], ["5", "6"])).toEqual(["1", "5", "6"]);
    expect(toggleCategoryGroup(["1", "5"], ["5", "6"])).toEqual(["1"]);
  });
});
