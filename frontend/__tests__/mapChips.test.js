import { describe, it, expect } from "vitest";
import {
  CATEGORY_CHIPS as RAW_CATEGORY_CHIPS,
  TOGGLE_CHIPS as RAW_TOGGLE_CHIPS,
  resolveCategoryId,
  resolveCategoryIds,
  chipStateToParams,
  boundsToCenterRadius,
} from "@/lib/map-chips";
import { heChipCopy } from "./helpers/he-chip-copy";

// MEH-2748: registries carry keys only; the chips as a Hebrew renderer sees them.
const CATEGORY_CHIPS = RAW_CATEGORY_CHIPS.map(heChipCopy);
const TOGGLE_CHIPS = RAW_TOGGLE_CHIPS.map(heChipCopy);

// MEH-1456 chunk 3: rows as /api/categories serves them — every row has a slug.
const dbCategories = [
  { id: 1, name: "בשר", slug: "meat" },
  { id: 2, name: "ירקות", slug: "veg" },
  { id: 3, name: "חלב וגבינות", slug: "dairy" },
  { id: 4, name: "לחמים ואפייה", slug: "bread" },
];

describe("CATEGORY_CHIPS + TOGGLE_CHIPS", () => {
  it("includes 'all' as the first chip with null slugs", () => {
    expect(CATEGORY_CHIPS[0]).toEqual({ key: "all", label: "כל", slugs: null });
  });

  it("MEH-1456 chunk 3: no chip keeps a list of Hebrew name variants", () => {
    for (const chip of RAW_CATEGORY_CHIPS) {
      expect(chip, chip.key).not.toHaveProperty("matches");
      expect(chip, chip.key).not.toHaveProperty("iconName");
    }
  });

  it("includes the four spec category chips with Hebrew labels", () => {
    // MEH-1082: labels unified with the app taxonomy.
    const labels = CATEGORY_CHIPS.map((c) => c.label);
    expect(labels).toContain("בשר ודגים");
    expect(labels).toContain("ירקות ופירות");
    expect(labels).toContain("חלב וביצים");
    expect(labels).toContain("מזווה");
    expect(labels).toContain("טיפוח ובית");
    // MEH-3911 (27/11): the group also holds «עוגות וקינוחים» — the label says so.
    expect(labels).toContain("מאפים וקינוחים");
  });

  it("MEH-1441: each category chip declares a glyph key (a slug); 'all' stays iconless", () => {
    const byKey = Object.fromEntries(CATEGORY_CHIPS.map((c) => [c.key, c]));
    // Reset chip is the differentiator — never gets a leading glyph.
    expect(byKey.all.iconKey).toBeUndefined();
    // Aggregate chips point at a slug glyph key (built into a 16px element at
    // the render site, keeping this module React-free).
    expect(byKey.meat.iconKey).toBe("meat");
    expect(byKey.produce.iconKey).toBe("veg");
    expect(byKey.dairy.iconKey).toBe("dairy");
    expect(byKey.bread.iconKey).toBe("bread");
  });

  it("category-tint: each category chip declares an iconColor from CATEGORY_STYLES; 'all' has none", () => {
    const byKey = Object.fromEntries(CATEGORY_CHIPS.map((c) => [c.key, c]));
    // Reset chip is never tinted.
    expect(byKey.all.iconColor).toBeUndefined();
    // Aggregate chips carry the category colour (mirrors map-categories.js —
    // dairy uses the WCAG-safe textColor #3b72ad, produce = produce-green).
    expect(byKey.meat.iconColor).toBe("#c04040");
    expect(byKey.produce.iconColor).toBe("#2e6853");
    expect(byKey.dairy.iconColor).toBe("#3b72ad");
    expect(byKey.bread.iconColor).toBe("#896714");
  });

  it("includes all expected toggle chip keys", () => {
    const keys = TOGGLE_CHIPS.map((c) => c.key);
    expect(keys).toContain("has_delivery");
    expect(keys).toContain("verified");
    expect(keys).toContain("grass_fed");
    expect(keys).toContain("gluten_free");
    expect(keys).toContain("vegan");
    // MEH-1438: vegetarian diet toggle.
    expect(keys).toContain("vegetarian");
    expect(keys).toContain("lactose_free");
    // MEH-1087: verified-only kosher toggle restored to /map.
    expect(keys).toContain("kosher");
    // MEH-1259: organic toggle removed from the /map FilterSheet.
    expect(keys).not.toContain("organic");
  });

  it("MEH-1087: kosher is a quality-group toggle with the locked label", () => {
    const kosher = TOGGLE_CHIPS.find((c) => c.key === "kosher");
    expect(kosher).toMatchObject({ label: "כשרות מאומתת", group: "quality" });
  });

  // This assertion used to read "no pickup toggle exists in TOGGLE_CHIPS", on
  // the MEH-1468 rationale that "pickup is not a producer toggle filter (it's a
  // map-layer toggle)". That premise was true until MEH-2046: `?pickup_points=true`
  // is now a real producer filter on GET /producers (an EXISTS over pickup /
  // market_stand location rows), so pickup is BOTH — a producer filter and,
  // separately, a marker-layer toggle.
  //
  // Conflating those two was the actual bug this ticket exists to fix: the layer
  // button sat on the map canvas looking like a filter. The invariant worth
  // pinning is therefore no longer "pickup is absent" but "the two are DISTINCT
  // things" — the filter is a TOGGLE_CHIPS member, the layer toggle is not and
  // must never become one (it was MapClient's `showSecondaryLayer`, which changed
  // what is DRAWN, not which businesses match; the toggle itself was removed
  // 13/11, so «איסוף עצמי» on /map now means only this filter).
  it("MEH-2046: pickup_points is a service-group producer filter", () => {
    const pickup = TOGGLE_CHIPS.find((c) => c.key === "pickup_points");
    expect(pickup).toMatchObject({ label: "איסוף עצמי", group: "service" });
  });

  it("MEH-2046: the marker-LAYER toggle is not a chip", () => {
    // The layer toggle has no TOGGLE_CHIPS key and must not acquire one — it
    // hides pins, it does not filter the result set. `pickup_points` is the
    // only pickup-shaped key here.
    const pickupish = TOGGLE_CHIPS.filter((c) => /pickup|layer|secondary/.test(c.key));
    expect(pickupish.map((c) => c.key)).toEqual(["pickup_points"]);
  });
});

describe("resolveCategoryId", () => {
  it("returns null for 'all' (no slugs)", () => {
    const all = CATEGORY_CHIPS.find((c) => c.key === "all");
    expect(resolveCategoryId(all, dbCategories)).toBe(null);
  });

  it("matches by slug", () => {
    const meat = CATEGORY_CHIPS.find((c) => c.key === "meat");
    expect(resolveCategoryId(meat, dbCategories)).toBe(1);
  });

  it("matches by slug even after the row's display name changed", () => {
    const meat = CATEGORY_CHIPS.find((c) => c.key === "meat");
    expect(resolveCategoryId(meat, [{ id: 99, name: "בשר טרי", slug: "meat" }])).toBe(99);
  });

  it("a row with no slug is matched through the taxonomy by its canonical name", () => {
    const meat = CATEGORY_CHIPS.find((c) => c.key === "meat");
    expect(resolveCategoryId(meat, [{ id: 98, name: "בשר" }])).toBe(98);
  });

  it("MEH-1456 chunk 3: a retired name variant with no slug resolves nothing", () => {
    const meat = CATEGORY_CHIPS.find((c) => c.key === "meat");
    expect(resolveCategoryId(meat, [{ id: 97, name: "בשר ודגים" }])).toBe(null);
  });

  it("returns null when no candidate matches", () => {
    const meat = CATEGORY_CHIPS.find((c) => c.key === "meat");
    expect(resolveCategoryId(meat, [])).toBe(null);
  });

  it("returns null for null/undefined chip", () => {
    expect(resolveCategoryId(null, dbCategories)).toBe(null);
    expect(resolveCategoryId(undefined, dbCategories)).toBe(null);
  });
});

// MEH-1465 Chunk A: an aggregate chip maps to ALL its matched DB ids, not just
// the first. This is the OR across the chip's slugs fix — resolveCategoryId (first-match)
// stays for the "does this chip match anything?" visibility check in useMapFilters.
describe("resolveCategoryIds", () => {
  it("returns [] for 'all' (no slugs)", () => {
    const all = CATEGORY_CHIPS.find((c) => c.key === "all");
    expect(resolveCategoryIds(all, dbCategories)).toEqual([]);
  });

  it("returns EVERY matched id when the DB carries several of the chip's slugs", () => {
    const meat = CATEGORY_CHIPS.find((c) => c.key === "meat");
    // meat.slugs = [meat, fish].
    const db = [
      { id: 1, name: "בשר", slug: "meat" },
      { id: 5, name: "דגים", slug: "fish" },
      { id: 9, name: "חלב וגבינות", slug: "dairy" }, // unrelated — excluded
    ];
    expect(resolveCategoryIds(meat, db)).toEqual([1, 5]);
  });

  it("returns ids in the chip's slug order, not the payload's id order", () => {
    const meat = CATEGORY_CHIPS.find((c) => c.key === "meat");
    // fish has the lower id here; meat comes first in the taxonomy.
    const db = [
      { id: 5, name: "דגים", slug: "fish" },
      { id: 9, name: "בשר", slug: "meat" },
    ];
    expect(resolveCategoryIds(meat, db)).toEqual([9, 5]);
  });

  it("returns the single id when only one slug matches", () => {
    const dairy = CATEGORY_CHIPS.find((c) => c.key === "dairy");
    expect(resolveCategoryIds(dairy, dbCategories)).toEqual([3]);
  });

  it("returns [] when no candidate matches / chip is nullish", () => {
    const meat = CATEGORY_CHIPS.find((c) => c.key === "meat");
    expect(resolveCategoryIds(meat, [])).toEqual([]);
    expect(resolveCategoryIds(null, dbCategories)).toEqual([]);
    expect(resolveCategoryIds(undefined, dbCategories)).toEqual([]);
  });
});

describe("chipStateToParams", () => {
  it("returns {} for the default 'all' state", () => {
    expect(
      chipStateToParams(
        { categoryKeys: [], organic: false, has_delivery: false },
        dbCategories,
      ),
    ).toEqual({});
  });

  it("maps a category chip to {category: [<ids>]} — always a list (MEH-1465)", () => {
    expect(
      chipStateToParams(
        { categoryKeys: ["dairy"], organic: false, has_delivery: false },
        dbCategories,
      ),
    ).toEqual({ category: [3] });
  });

  it("MEH-1465: an aggregate chip emits ALL its matched ids (OR across the chip's slugs)", () => {
    const db = [
      { id: 1, name: "בשר", slug: "meat" },
      { id: 5, name: "דגים", slug: "fish" },
      { id: 2, name: "ירקות", slug: "veg" },
    ];
    expect(
      chipStateToParams(
        { categoryKeys: ["meat"], organic: false, has_delivery: false },
        db,
      ),
    ).toEqual({ category: [1, 5] });
  });

  it("ignores a category chip whose match isn't in the DB", () => {
    expect(
      chipStateToParams(
        { categoryKeys: ["meat"], organic: false, has_delivery: false },
        [], // empty DB → no match
      ),
    ).toEqual({});
  });

  it("MEH-1465: multi-select unions the ids of ALL selected chips", () => {
    // dairy → [3], bread → [4]; the OR union is [3, 4] (chip-array order).
    expect(
      chipStateToParams(
        { categoryKeys: ["dairy", "bread"], organic: false, has_delivery: false },
        dbCategories,
      ),
    ).toEqual({ category: [3, 4] });
  });

  it("MEH-1465: unions an aggregate chip's ids with a single-id chip", () => {
    const db = [
      { id: 1, name: "בשר", slug: "meat" },
      { id: 5, name: "דגים", slug: "fish" },
      { id: 3, name: "חלב וגבינות", slug: "dairy" },
    ];
    // meat → [1, 5], dairy → [3]; union preserves insertion order → [1, 5, 3].
    expect(
      chipStateToParams({ categoryKeys: ["meat", "dairy"] }, db),
    ).toEqual({ category: [1, 5, 3] });
  });

  it("MEH-1465: dedups ids across the selection (Set union — defensive)", () => {
    // A duplicated key must not double-emit its id.
    expect(
      chipStateToParams({ categoryKeys: ["dairy", "dairy"] }, dbCategories),
    ).toEqual({ category: [3] });
  });

  it("composes category + grass_fed + delivery into one param object", () => {
    // MEH-1259: organic removed — grass_fed stands in as the quality toggle.
    expect(
      chipStateToParams(
        { categoryKeys: ["produce"], grass_fed: true, has_delivery: true },
        dbCategories,
      ),
    ).toEqual({ category: [2], grass_fed: true, has_delivery: true });
  });

  it("MEH-1087: kosher state maps to the verified-only ?kosher param", () => {
    expect(
      chipStateToParams({ categoryKeys: [], kosher: true }, dbCategories),
    ).toEqual({ kosher: true });
  });

  it("MEH-1438: vegetarian state maps to the ?vegetarian param", () => {
    expect(
      chipStateToParams({ categoryKeys: [], vegetarian: true }, dbCategories),
    ).toEqual({ vegetarian: true });
  });

  it("ignores a lingering organic state key (filter removed — MEH-1259)", () => {
    expect(
      chipStateToParams(
        { categoryKeys: [], organic: true, has_delivery: false },
        dbCategories,
      ),
    ).toEqual({});
  });
});

describe("boundsToCenterRadius", () => {
  it("returns null for falsy or malformed input", () => {
    expect(boundsToCenterRadius(null)).toBe(null);
    expect(boundsToCenterRadius({})).toBe(null);
    expect(
      boundsToCenterRadius({ north: 32, south: 31, east: "bad", west: 34 }),
    ).toBe(null);
  });

  it("computes the center latitude/longitude", () => {
    const result = boundsToCenterRadius({
      north: 32.1,
      south: 31.7,
      east: 35.3,
      west: 34.7,
    });
    expect(result.lat).toBeCloseTo(31.9, 5);
    expect(result.lng).toBeCloseTo(35.0, 5);
  });

  it("returns a positive integer radius (km, ceiled)", () => {
    const result = boundsToCenterRadius({
      north: 32.1,
      south: 31.7,
      east: 35.3,
      west: 34.7,
    });
    expect(result.radius_km).toBeGreaterThan(0);
    expect(Number.isInteger(result.radius_km)).toBe(true);
  });

  it("zero-area bounds → 0 radius", () => {
    const result = boundsToCenterRadius({
      north: 32,
      south: 32,
      east: 34,
      west: 34,
    });
    expect(result.radius_km).toBe(0);
  });
});
