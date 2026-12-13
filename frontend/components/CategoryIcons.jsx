// @ts-check
"use client";

/**
 * Module:   CategoryIcons
 * Purpose:  The single geometric icon set for every non-photo category surface
 *           (map pins, register selector, category-card glyph fallback). One
 *           unified line family — 11 Phosphor re-exports + 6 vendored glyphs
 *           (Tabler MIT ×5, Material Symbols Apache-2.0 ×1) normalized to the
 *           Phosphor line weight. Keyed by the canonical DB category name.
 *           The line shell, OliveOil and Hive live in icons/FoodGlyphs.jsx
 *           (shared with the «בעונה» badge, MEH-4356).
 * Touches:  nothing (pure presentational SVG; no hooks, no I/O).
 * Does NOT: own the taxonomy (backend/seed_data.py — 18 rows), the map colours
 *           (lib/map-categories.js), or the homepage photo cards
 *           (lib/home-categories.js + HomeCategoryGrid.jsx — MEH-1183, photos
 *           stay; glyphs are the no-photo FALLBACK only).
 * Related:  lib/map-categories.js (imports Meat/OliveOil/Hive/FishSimple),
 *           components/CategorySelector.jsx (popular-6 glyphs),
 *           frontend/lib/icons/LICENSES.md (MIT + Apache-2.0 + CC0 texts).
 * History:  PREMIUM_DESIGN (hand-drawn creation); MEH-683 (LOCKED v2.1 —
 *           supersedes the hand-drawn "Assembly v2" family with the unified
 *           Phosphor + vendored geometric set; re-keyed by canonical DB name).
 *
 * Weight normalization (MEH-683 V4): Tabler ships at 2/24 (≈8.3%); rendered
 * here at strokeWidth 1.5/24 (6.25%) to sit optically flush with Phosphor
 * "regular" in a 44px / 16px lineup. Material `hive` is an inherently filled
 * honeycomb (no stroke) — vendored as fill; it reads as one family at pin size.
 *
 * Colour: `currentColor` by default so a `text-*` token on the wrapper colours
 * the glyph (honey gold `#C8821E` is applied by the consumer, never here). The
 * map passes an explicit white via the `color` prop.
 */

import {
  FishSimple,
  Carrot,
  Cheese,
  Bread,
  Egg,
  Jar,
  CookingPot,
  Pepper,
  Wine,
  HandSoap,
  FlowerLotus,
  CoffeeBean,
  BowlFood,
  Cake,
} from "@phosphor-icons/react";
import { TablerGlyph, Hive, OliveOil } from "@/components/icons/FoodGlyphs";

// בשר · Tabler `meat` (MIT). See frontend/lib/icons/LICENSES.md.
function Meat(props) {
  return (
    <TablerGlyph {...props}>
      <path d="M13.62 8.382l1.966 -1.967a2 2 0 1 1 3.414 -1.415a2 2 0 1 1 -1.413 3.414l-1.82 1.821" />
      <path d="M5.904 18.596c2.733 2.734 5.9 4 7.07 2.829c1.172 -1.172 -.094 -4.338 -2.828 -7.071c-2.733 -2.734 -5.9 -4 -7.07 -2.829c-1.172 1.172 .094 4.338 2.828 7.071" />
      <path d="M7.5 16l1 1" />
      <path d="M12.975 21.425c3.905 -3.906 4.855 -9.288 2.121 -12.021c-2.733 -2.734 -8.115 -1.784 -12.02 2.121" />
    </TablerGlyph>
  );
}

// פירות · Tabler `apple` (MIT).
function Apple(props) {
  return (
    <TablerGlyph {...props}>
      <path d="M4 11.319c0 3.102 .444 5.319 2.222 7.978c1.351 1.797 3.156 2.247 5.08 .988c.426 -.268 .97 -.268 1.397 0c1.923 1.26 3.728 .809 5.079 -.988c1.778 -2.66 2.222 -4.876 2.222 -7.977c0 -2.661 -1.99 -5.32 -4.444 -5.32c-1.267 0 -2.41 .693 -3.22 1.44a.5 .5 0 0 1 -.672 0c-.809 -.746 -1.953 -1.44 -3.22 -1.44c-2.454 0 -4.444 2.66 -4.444 5.319" />
      <path d="M7 12c0 -1.47 .454 -2.34 1.5 -3" />
      <path d="M12 7c0 -1.2 .867 -4 3 -4" />
    </TablerGlyph>
  );
}

// שוקולד וממתקים בוטיק · Tabler `chocolate` (MIT).
function Chocolate(props) {
  return (
    <TablerGlyph {...props}>
      <path d="M12 21v-16" />
      <path d="M6 15h12" />
      <path d="M6 9h10.5" />
      <path d="M10.05 3a2.5 2.5 0 0 0 3.987 1.47a3 3 0 0 0 2.047 2.387a2.504 2.504 0 0 0 1.916 3.093v9.05a2 2 0 0 1 -2 2h-8a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h2.05" />
    </TablerGlyph>
  );
}

// קוסמטיקה טבעית · Tabler `perfume` (MIT).
function Perfume(props) {
  return (
    <TablerGlyph {...props}>
      <path d="M10 6v3" />
      <path d="M14 6v3" />
      <path d="M5 11a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2l0 -8" />
      <path d="M10 15a2 2 0 1 0 4 0a2 2 0 1 0 -4 0" />
      <path d="M9 3h6v3h-6l0 -3" />
    </TablerGlyph>
  );
}

// נרות וארומה · Tabler `candle` (MIT) — Sapir's pick (MEH-683, 21/07).
function Candle(props) {
  return (
    <TablerGlyph {...props}>
      <path d="M9 21h6v-10a1 1 0 0 0 -1 -1h-4a1 1 0 0 0 -1 1l0 10" />
      <path d="M12 2l1.465 1.638a2 2 0 1 1 -3.015 .099l1.55 -1.737" />
    </TablerGlyph>
  );
}

// MEH-3076: the glyphs are reached through CATEGORY_GLYPHS only (keyed by
// slug), so the components are no longer exported one by one.

/**
 * CATEGORY_GLYPHS — category slug → glyph component (MEH-3076: keyed by the
 * stable slug of lib/category-taxonomy.js, no longer by the Hebrew DB name).
 * MEH-4467: the old name-keyed CATEGORY_ICONS view is gone; callers hold slugs.
 * CategoryTaxonomyGuard.test.js fails when a taxonomy slug has no glyph here.
 */
export const CATEGORY_GLYPHS = {
  meat: Meat,
  fish: FishSimple,
  veg: Carrot,
  fruit: Apple,
  dairy: Cheese,
  bread: Bread,
  eggs: Egg,
  honey: Hive,
  oil: OliveOil,
  ferments: Jar,
  prepared: CookingPot,
  spices: Pepper,
  drinks: Wine,
  chocolate: Chocolate,
  care: HandSoap,
  cosmetics: Perfume,
  herbs: FlowerLotus,
  candles: Candle,
  // MEH-3401: roasteries only, so the bean, not a café cup.
  coffee: CoffeeBean,
  // MEH-3738: cooked to order — a served bowl, apart from «מוצרים מוכנים»'s pot.
  "cooked-to-order": BowlFood,
  // MEH-3911: cakes and desserts — apart from «לחמים ואפייה»'s loaf.
  "cakes-desserts": Cake,
};
