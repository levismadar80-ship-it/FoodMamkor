// @ts-check
/**
 * Module:   use-category-chips
 * Purpose:  The category chip row of the discovery surfaces: «כל הקטגוריות»
 *           first, then the 6 department groups /map shows (MEH-2783), each
 *           with its glyph and tint, plus which chips are lit for a selection.
 *           One builder for /producers and home, so the two rows cannot drift.
 *           Home's compact row moves the reset to the end, as in its photo
 *           shelf (HomeProducersGrid.jsx).
 * Touches:  none — derives chips from the categories it is given.
 * Does NOT: decide which categories are visible (the caller's data gate), hold
 *           the selection, or fetch (ProducersClient.handleCategorySelect,
 *           use-home-page.handleCategorySelect own that). Renders nothing:
 *           components/ChipScrollRow.jsx draws the row.
 * Related:  lib/map-chips.js categoryGroupRow / toggleCategoryGroup.
 * History:  MEH-3080 (Sapir 07/12, «כמו בדף כל בתי העסק»): moved out of
 *           ProducersClient.jsx when home took the same sticky category row
 *           (rule of two, MEH-3612). The body is the /producers code unchanged.
 */
import { useTranslations } from "next-intl";
import { categoryLabel } from "@/lib/category-label"; // MEH-3076: name follows the locale
import { categoryGroupRow, toggleCategoryGroup } from "@/lib/map-chips";
import { CATEGORY_STYLES, resolveCategoryGlyph } from "@/lib/category-registry";
import { useChipCopy } from "@/lib/use-chip-copy";

/**
 * @param {{ categories: any[], visibleCategories: any[], selected: string[] }} args
 * `selected` is the list of active category ids (strings).
 */
export function useCategoryChips({ categories, visibleCategories, selected }) {
  const tRoot = useTranslations();
  const withChipCopy = useChipCopy(); // MEH-2748: chip words from messages
  // MEH-2783 (Sapir 06/11): the row shows the 6 department groups /map shows
  // (lib/map-chips.js CATEGORY_CHIPS), not one chip per DB category. A group
  // is offered when any of its categories is visible, and a category no group
  // claims keeps its own chip.
  const row = categoryGroupRow(categories, visibleCategories, CATEGORY_STYLES);
  // MEH-1441: each chip gets a 16px leading glyph; an unmapped glyph renders NO
  // icon, never a Leaf fallback. The INACTIVE glyph is tinted with the category
  // colour (textColor is the WCAG-safe variant); a category with no
  // CATEGORY_STYLES entry stays currentColor (MEH-763 palette lock). The active
  // chip ignores iconColor (ChipScrollRow) so its glyph stays white.
  const chips = [
    { key: "all", label: tRoot("producers.filters.category_all") },
    ...row.map((g) => {
      const c = g.dbCategory;
      // MEH-2163: resolveCategoryGlyph takes a category object OR its slug.
      const { glyph: Glyph, isFallback } = resolveCategoryGlyph(c ?? g.glyphSlug ?? "");
      const style = c && Object.hasOwn(CATEGORY_STYLES, c.slug ?? "") ? CATEGORY_STYLES[c.slug] : null;
      const iconColor = c ? (style ? (style.textColor ?? style.color) : undefined) : g.iconColor;
      const label = c ? categoryLabel(tRoot, c) : withChipCopy({ key: g.key }).label;
      return {
        key: g.key,
        label,
        ...(isFallback || (!c && !g.glyphSlug) ? {} : { icon: <Glyph size={16} />, ...(iconColor ? { iconColor } : {}) }),
      };
    }),
  ];
  const activeKeys = new Set(
    row.filter((g) => g.ids.some((id) => selected.includes(id))).map((g) => g.key),
  );
  /** The selection after a tap on chip `key` ("all" clears it). */
  const nextSelection = (key) => {
    if (key === "all") return [];
    const group = row.find((g) => g.key === key);
    return toggleCategoryGroup(selected, group ? group.ids : [key]);
  };
  /** The label of the first lit chip, for a heading or an empty state. */
  const activeLabel = chips.find((c) => activeKeys.has(c.key))?.label ?? null;
  return { row, chips, activeKeys, nextSelection, activeLabel };
}
