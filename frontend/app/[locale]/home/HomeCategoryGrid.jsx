// @ts-check
"use client";

import Image from "next/image";
import { forwardRef } from "react";
import { useTranslations } from "next-intl";
// MEH-2163: the no-photo glyph AND its fallback come from the registry's total lookup.
import { resolveCategoryGlyph } from "@/lib/category-registry";
import Pressable from "@/components/ui/Pressable";

/**
 * The home page's ONE category row (Sapir 11/12, «כמו wolt»: the photo row
 * «גלו לפי קטגוריה» and the chip row above the businesses repeated each other,
 * with two category sets — «בשר» beside «בשר ודגים» — and two behaviours, a
 * link away and a filter in place).
 *
 * Now: the photo tiles sit at the top of «בתי עסק מקומיים» and ARE the
 * category filter. Their set is the chip row's department groups
 * (useCategoryChips → categoryTiles in lib/home-categories.js), and a tap
 * filters the grid in place through the same handler the chips use; a second
 * tap clears it. Once this row scrolls away, the same groups appear as chips in
 * the sticky bar below (HomeProducersGrid.jsx), as Wolt's category row
 * collapses into its sticky bar.
 *
 * Layout (MEH-3061 / Sapir 07/12): phone = one swipeable row of 76px rounded
 * tiles, bled to the screen edges, four in view and the next peeking; from md
 * an equal grid row (6 columns md, 10-column track lg so tiles stay small).
 * A photo with its name under it, no frame (MEH-3061), flat, no scrim
 * (MEH-1183), alt="" since the button already says the name (MEH-3191).
 *
 * States: 0 tiles → renders nothing · 1 / many → one button each, the lit one
 * aria-pressed with a primary ring and a primary name.
 *
 * Does NOT: own the selection or the group set (use-home-page /
 * use-category-chips), or scroll the page.
 *
 * Props:
 *   tiles: {key, label, image, glyphSource}[] — categoryTiles().
 *   activeKeys: Set<string> — the lit groups.
 *   onSelect(key): the tap.
 */
export const HomeCategoryGrid = forwardRef(
  /**
   * @param {{ tiles: Array<{key: string, label: string, image: string|null, glyphSource: any}>, activeKeys: Set<string>, onSelect: (key: string) => void }} props
   * @param {import("react").ForwardedRef<HTMLDivElement>} ref
   */
  function HomeCategoryGrid({ tiles, activeKeys, onSelect }, ref) {
    const t = useTranslations();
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
        className="-mx-4 px-4 mb-4 flex gap-2.5 overflow-x-auto pb-2 scrollbar-hide snap-x snap-proximity scroll-px-4 md:mx-0 md:px-0 md:pb-0 md:overflow-visible md:grid md:grid-cols-6 lg:grid-cols-10 md:gap-4"
        data-testid="home-category-grid"
      >
        {tiles.map((tile, idx) => {
          const active = activeKeys.has(tile.key);
          const { glyph: LineArt, isFallback } = resolveCategoryGlyph(tile.glyphSource);
          const frame = [
            "relative overflow-hidden aspect-square rounded-lg md:rounded-md transition-shadow",
            active ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : "",
          ].join(" ");
          return (
            <Pressable
              key={tile.key}
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(tile.key)}
              className="group shrink-0 w-[76px] snap-start md:w-auto flex flex-col rounded-md focus-ring text-center md:text-start"
              data-testid="home-category-card"
              data-key={tile.key}
            >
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
                className={[
                  "pt-1.5 md:pt-2 font-headline-md font-bold leading-tight text-sm [overflow-wrap:anywhere] group-hover:underline decoration-accent decoration-1 underline-offset-4",
                  active ? "text-primary" : "text-text",
                ].join(" ")}
                data-testid="home-category-caption"
              >
                {tile.label}
              </span>
            </Pressable>
          );
        })}
      </div>
    );
  },
);
