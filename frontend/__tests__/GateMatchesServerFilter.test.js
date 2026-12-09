/**
 * MEH-4237 (Sapir 03/12, «איפה כל הסינונים של התזונה») — a gated switch is
 * shown when enough businesses would match it, so the count must use the
 * same condition the server filter uses.
 *
 * Measured on prod 03/12 (26 businesses): `?vegan=true` returns 5
 * (`producer_listing.py` ORs `vegan_scope = 'all'` into the product test,
 * `_SCOPE_COLUMN_FOR_AXIS`), while the gate counted `has_vegan_products`
 * alone and found 1, so «מתאים לטבעונים» was hidden. And «מאומת» was always
 * shown although no business was verified, a filter that returned 0.
 */
import { describe, it, expect } from "vitest";
import { GATED_AXIS_PREDICATES, visibleAxisChips } from "@/lib/producer-filters";

const chip = (key) => ({ key });
const ready = (chips, catalog, chipState = {}) =>
  visibleAxisChips({ chips: chips.map(chip), catalog, status: "ready", complete: true, chipState }).map((c) => c.key);

describe("the gate counts what the server filter returns", () => {
  it("counts a «הכל טבעוני» declaration with no vegan product tagged", () => {
    expect(GATED_AXIS_PREDICATES.vegan({ has_vegan_products: false, vegan_scope: "all" })).toBe(true);
    expect(GATED_AXIS_PREDICATES.vegan({ has_vegan_products: false, vegan_scope: "some" })).toBe(false);
  });

  it("counts a «הכל צמחוני» declaration with no vegetarian product tagged", () => {
    expect(GATED_AXIS_PREDICATES.vegetarian({ has_vegetarian_products: false, vegetarian_scope: "all" })).toBe(true);
    expect(GATED_AXIS_PREDICATES.vegetarian({ has_vegetarian_products: false, vegetarian_scope: "unknown" })).toBe(false);
  });

  it("counts a «הכל טבעוני» declaration as vegetarian too (MEH-4459)", () => {
    expect(
      GATED_AXIS_PREDICATES.vegetarian({ has_vegetarian_products: false, vegetarian_scope: "unknown", vegan_scope: "all" }),
    ).toBe(true);
    expect(
      GATED_AXIS_PREDICATES.vegetarian({ has_vegetarian_products: false, vegetarian_scope: "unknown", vegan_scope: "some" }),
    ).toBe(false);
  });

  it("shows «מתאים לטבעונים» for the prod shape: 1 tagged + 4 declared", () => {
    const catalog = [
      { has_vegan_products: true, vegan_scope: "unknown" },
      ...Array.from({ length: 4 }, () => ({ has_vegan_products: false, vegan_scope: "all" })),
    ];
    expect(ready(["vegan"], catalog)).toEqual(["vegan"]);
  });
});

describe("«מאומת» and «כשרות מאומתת» show only when one business matches", () => {
  it("hides both when no business is verified", () => {
    expect(ready(["verified", "kosher"], [{ verified_at: null, kashrut_verified_at: null }])).toEqual([]);
  });
  it("shows each once one business matches", () => {
    const catalog = [{ verified_at: "2026-11-01T00:00:00Z" }, { kashrut_verified_at: "2026-11-01T00:00:00Z" }];
    expect(ready(["verified", "kosher"], catalog)).toEqual(["verified", "kosher"]);
  });
  it("keeps an active one even at 0, so an old link is not stranded", () => {
    expect(ready(["verified"], [{}], { verified: true })).toEqual(["verified"]);
  });
});
