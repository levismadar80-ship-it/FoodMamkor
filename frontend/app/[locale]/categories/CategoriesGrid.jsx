// @ts-check
"use client";

/**
 * Module:   CategoriesGrid
 * Purpose:  The body of /categories: one grid of category tiles (glyph, name,
 *           «N בתי עסק»), with no group headings. Server-rendered with the
 *           page; it is a client component only because the glyphs live in a
 *           client module (components/icons/CategoryIcons.jsx). It reads nothing
 *           after load.
 * Does NOT: decide which tiles exist, their order or their links
 *           (lib/categories-page.js), or fetch anything.
 * Related:  app/[locale]/categories/page.js ·
 *           app/[locale]/home/HomeCategoryGrid.jsx (the glyph fallback rule,
 *           and the same three-across grid in its «כל הקטגוריות» window).
 * History:  MEH-4615 (creation, 17/12/2026, a section with a heading per
 *           group). One grid since 23/12/2026 (Sapir, card «רשת אחת»): four of
 *           six groups held one category, so most rows were half empty.
 *
 * States: 0 tiles → the page shows its empty line instead of this · 1 tile →
 * one tile · many → only the last row can be partly empty. No reveal: every
 * tile is always shown.
 */
import { Link } from "@/i18n/navigation";
import { CATEGORY_STYLES, resolveCategoryGlyph } from "@/lib/category-registry";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch";
import { catInk } from "@/lib/category-ink";
import { COLOR } from "@/lib/color-tokens";
import IconCircle from "@/components/ui/IconCircle";

/**
 * @typedef {{ key: string, href: string, label: string, count: string, glyphSource: { slug?: string | null } }} Tile
 * @param {{ tiles: Tile[] }} props
 */
export default function CategoriesGrid({ tiles }) {
  const intent = useIntentPrefetch();
  return (
    // Three across; two when the reader's enlarged text does not fit three.
    <div className="[container:categories/inline-size]">
    <ul className="mt-6 grid grid-cols-3 [@container_categories_(max-width:14rem)]:grid-cols-2 gap-3 max-[359px]:gap-2 md:mt-8 md:grid-cols-4 md:gap-4 lg:grid-cols-6" data-testid="categories-tiles">
      {tiles.map((tile) => {
        const { glyph: Glyph } = resolveCategoryGlyph(tile.glyphSource);
        const style = tile.glyphSource?.slug ? CATEGORY_STYLES[tile.glyphSource.slug] : undefined;
        const tint = style ? (style.textColor ?? style.color) : undefined;
        return (
          <li key={tile.key}>
            {/* Tighter under 360px, so «Vegetables» stays in one piece at 320. */}
            {/* MEH-4088: no prefetch on sight; loaded on intent (MEH-2850). */}
            <Link
              prefetch={false}
              {...intent(tile.href)}
              href={tile.href}
              data-testid="categories-tile"
              data-href={tile.href}
              className="group flex h-full flex-col items-center gap-1 rounded-lg border border-border bg-surface px-2 py-3 text-center max-[359px]:px-1 transition-colors hover:border-primary focus-ring md:py-5"
            >
              <IconCircle tone="cream" className="mb-1 cat-ink" style={catInk(tint ?? COLOR.primary)}>
                {/* The fallback Leaf too at the default weight: only the
                    home grid draws it thin (MEH-3089, PhosphorWeights). */}
                <Glyph className="h-7 w-7" aria-hidden="true" />
              </IconCircle>
              {/* flex-1: a one-line name keeps its count level with a two-line neighbour's. */}
              <span className="flex flex-1 items-center text-sm font-bold leading-tight text-fg [overflow-wrap:anywhere] group-hover:text-primary md:text-base" data-testid="categories-tile-name">
                {tile.label}
              </span>
              <span className="text-sm text-fg-muted" data-testid="categories-tile-count">
                {tile.count}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
    </div>
  );
}
