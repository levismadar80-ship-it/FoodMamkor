// @ts-check
"use client";

/**
 * Module:   CategoryGroups
 * Purpose:  The body of /categories (MEH-4615): one section per department
 *           group, its heading, and a grid of category tiles (glyph, name,
 *           «N בתי עסק»). Server-rendered with the page; it is a client
 *           component only because the glyphs live in a client module
 *           (components/CategoryIcons.jsx). It reads nothing after load.
 * Does NOT: decide which tiles exist, their order or their links
 *           (lib/categories-page.js), or fetch anything.
 * Related:  app/[locale]/categories/page.js ·
 *           app/[locale]/home/HomeCategoryGrid.jsx (the glyph fallback rule).
 * History:  MEH-4615 (creation, 17/12/2026).
 *
 * States: 0 groups → the page shows its empty line instead of this · 1 group
 * with 1 tile → one section, one tile · many → one section per group, in the
 * chip row's order. No reveal: every tile is always shown.
 */
import { Link } from "@/i18n/navigation";
import SectionHeading from "@/components/ui/SectionHeading";
import { CATEGORY_STYLES, resolveCategoryGlyph } from "@/lib/category-registry";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch";

/**
 * @typedef {{ key: string, href: string, label: string, count: string, glyphSource: { slug?: string | null } }} Tile
 * @param {{ groups: Array<{ key: string, heading: string, tiles: Tile[] }> }} props
 */
export default function CategoryGroups({ groups }) {
  const intent = useIntentPrefetch();
  return (
    <div className="mt-6 space-y-10 md:mt-8" data-testid="categories-groups">
      {groups.map((group) => (
        <section key={group.key} aria-labelledby={`categories-group-${group.key}`} data-testid="categories-group" data-group={group.key}>
          <SectionHeading id={`categories-group-${group.key}`}>{group.heading}</SectionHeading>
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {group.tiles.map((tile) => {
              const { glyph: Glyph, isFallback } = resolveCategoryGlyph(tile.glyphSource);
              const style = tile.glyphSource?.slug ? CATEGORY_STYLES[tile.glyphSource.slug] : undefined;
              const tint = style ? (style.textColor ?? style.color) : undefined;
              return (
                <li key={tile.key}>
                  {/* MEH-4088: no prefetch on sight; loaded on intent (MEH-2850). */}
                  <Link
                    prefetch={false}
                    {...intent(tile.href)}
                    href={tile.href}
                    data-testid="categories-tile"
                    data-href={tile.href}
                    className="group flex h-full min-h-[88px] flex-col gap-2 rounded-lg border border-border bg-surface p-3 transition-colors hover:border-primary focus-ring"
                  >
                    <span className="grid h-10 w-10 place-items-center rounded-full bg-background text-primary" style={tint ? { color: tint } : undefined}>
                      {isFallback ? (
                        <Glyph weight="thin" className="h-6 w-6" aria-hidden="true" />
                      ) : (
                        <Glyph className="h-6 w-6" aria-hidden="true" />
                      )}
                    </span>
                    <span className="font-bold leading-tight text-fg [overflow-wrap:anywhere] group-hover:text-primary" data-testid="categories-tile-name">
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
        </section>
      ))}
    </div>
  );
}
