// @ts-check
"use client";

import Image from "next/image";
import { forwardRef } from "react";
import { useTranslations } from "next-intl";
// MEH-2163: the no-photo glyph AND its fallback come from the registry's total lookup.
import { resolveCategoryGlyph } from "@/lib/category-registry";
import { Link } from "@/i18n/navigation";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch"; // MEH-4088
import { trackEvent } from "@/lib/analytics";

/**
 * The home page's ONE category row (Sapir 11/12, «כמו wolt»: the photo row
 * «גלו לפי קטגוריה» and the chip row above the businesses repeated each other,
 * with two category sets — «בשר» beside «בשר ודגים»).
 *
 * The photo tiles sit at the top of «בתי עסק מקומיים», one per department
 * group of the chip row (useCategoryChips → categoryTiles in
 * lib/home-categories.js). MEH-3080 (Sapir 12/12, «לא אישרתי להוריד»): a tile
 * is a real link again and OPENS its category page (`tile.href`,
 * lib/home-categories.js categoryTileHref → lib/region-pages.js categoryHref),
 * as the tiles did before 11/12 — navigable, crawlable, Back-able. Filtering
 * the grid in place stays with the sticky chips below (HomeProducersGrid.jsx),
 * which take over once this row scrolls away. A tile carries no lit state: a
 * tap leaves the page, so a ring would mark something the tap does not toggle.
 *
 * Layout (MEH-3061 / Sapir 07/12): phone = one swipeable row of 76px rounded
 * tiles, bled to the screen edges, four in view and the next peeking; from md
 * an equal grid row (6 columns md, 10-column track lg so tiles stay small).
 * A photo with its name under it, no frame (MEH-3061), flat, no scrim
 * (MEH-1183), alt="" since the link already says the name (MEH-3191).
 * MEH-3080 (12/12): pt-1/-mt-1 keep the 4px focus ring inside the phone
 * scrollport — `overflow-x: auto` clips the y axis too, and the ring's top was
 * cut off (Sapir's screenshot of the lit tiles, 12/12).
 *
 * States: 0 tiles → renders nothing · 1 / many → one link each; a tile with no
 * href (no category id resolved, never in practice) renders inert, not dead.
 *
 * Does NOT: own the group set (use-category-chips) or filter the grid.
 *
 * Props:
 *   tiles: {key, label, image, glyphSource, ids, href}[] — categoryTiles().
 */
export const HomeCategoryGrid = forwardRef(
  /**
   * @param {{ tiles: Array<{key: string, label: string, image: string|null, glyphSource: any, ids?: string[], href?: string|null}> }} props
   * @param {import("react").ForwardedRef<HTMLDivElement>} ref
   */
  function HomeCategoryGrid({ tiles }, ref) {
    const t = useTranslations();
    // MEH-4088: no prefetch on sight — five tiles in view each pulled the
    // /producers RSC into every home load; load it on intent (MEH-2850).
    const intent = useIntentPrefetch();
    if (tiles.length === 0) return null;
    return (
      // MEH-3080 (11/12): data-chat-hide steps the phone chat button aside
      // while the row is on screen, so it does not catch taps meant for the
      // last tiles (ChatWidget.jsx, MEH-2835 PR 2); desktop keeps it.
      <div
        ref={ref}
        data-chat-hide=""
        role="group"
        aria-label={t("producers.filters.category_label")}
        className="-mx-4 px-4 -mt-1 pt-1 mb-4 flex gap-2.5 overflow-x-auto pb-2 scrollbar-hide snap-x snap-proximity scroll-px-4 md:mx-0 md:px-0 md:mt-0 md:pt-0 md:pb-0 md:overflow-visible md:grid md:grid-cols-6 lg:grid-cols-10 md:gap-4"
        data-testid="home-category-grid"
      >
        {tiles.map((tile, idx) => {
          const { glyph: LineArt, isFallback } = resolveCategoryGlyph(tile.glyphSource);
          const frame = "relative overflow-hidden aspect-square rounded-lg md:rounded-md";
          const body = (
            <>
              {tile.image ? (
                <span className={frame} data-testid="home-category-image-frame">
                  <Image
                    data-testid="home-category-image"
                    src={tile.image}
                    alt=""
                    fill
                    sizes="(min-width: 1024px) 112px, (min-width: 768px) 16vw, 76px"
                    className="object-cover transition-transform duration-base ease-quart motion-safe:group-hover:scale-105"
                    priority={idx < 2}
                  />
                </span>
              ) : (
                <span className={["grid place-items-center bg-background text-primary", frame].join(" ")} data-testid="home-category-image-frame">
                  {isFallback ? (
                    <LineArt weight="thin" className="w-12 h-12 max-w-[50%] max-h-[50%]" aria-hidden="true" />
                  ) : (
                    <LineArt className="w-12 h-12 max-w-[50%] max-h-[50%]" aria-hidden="true" />
                  )}
                </span>
              )}
              <span
                className="pt-1.5 md:pt-2 font-headline-md font-bold leading-tight text-sm text-text [overflow-wrap:anywhere] group-hover:underline decoration-accent decoration-1 underline-offset-4"
                data-testid="home-category-caption"
              >
                {tile.label}
              </span>
            </>
          );
          const cls = "group shrink-0 w-[76px] snap-start md:w-auto flex flex-col rounded-md focus-ring text-center md:text-start";
          return tile.href ? (
            <Link
              key={tile.key}
              prefetch={false}
              {...intent(tile.href)}
              href={tile.href}
              onClick={() =>
                trackEvent("home_category_filter", { category: tile.ids ?? [], group: tile.key, source: "tile" })
              }
              className={cls}
              data-testid="home-category-card"
              data-key={tile.key}
            >
              {body}
            </Link>
          ) : (
            <div key={tile.key} className={cls} data-testid="home-category-card" data-key={tile.key}>
              {body}
            </div>
          );
        })}
      </div>
    );
  },
);
