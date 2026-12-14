// @ts-check
"use client";

import Image from "next/image";
import { forwardRef } from "react";
import { useTranslations } from "next-intl";
// MEH-2163: the no-photo glyph AND its fallback come from the registry's total lookup.
import { resolveCategoryGlyph } from "@/lib/category-registry";
import { Link } from "@/i18n/navigation";
import { trackEvent } from "@/lib/analytics";
import Pressable from "@/components/ui/Pressable";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch"; // MEH-3748

/**
 * The home page's ONE category row (Sapir 11/12, «כמו wolt»: one row of photo
 * tiles instead of the photo row «גלו לפי קטגוריה» plus a chip row with
 * other names).
 *
 * A tile opens its category page, /producers with the group's ids (ADR-046
 * row 5; Sapir 12/12: «מה קרה לדף שנפתח כשלוחצים על הקטגוריה לא אישרתי
 * להסיר אותו»). That is how the tiles worked up to v1.5.46 (MEH-1080), and a
 * page can be shared and returned to. From 11/12 to 13/12 a tap filtered the
 * grid in place instead. A home URL that still carries ?category= (an old
 * link) lights its tile, and that one lit tile is a button that clears it
 * (onClear), as a second tap did before. The lit state is known only after
 * the browser reads the URL, so it changes a ring and an element, never the
 * layout (a chip row shown for it moved the page 56px on desktop, CLS 0.134).
 *
 * Layout (MEH-3061 / Sapir 07/12): phone = one swipeable row of 76px rounded
 * tiles, bled to the screen edges, four in view and the next peeking; from md
 * an equal grid row (6 columns md, 10-column track lg so tiles stay small).
 * A photo with its name under it, no frame (MEH-3061), flat, no scrim
 * (MEH-1183), alt="" since the link's name is the caption (MEH-3191).
 * The phone row is a scroll container, which clips what passes its edge, so
 * it carries pt-1: the lit tile's ring (2px + 2px offset) was cut off at the
 * top (Sapir 12/12: «זה קצת נחתך כשאני בוחרת בקטגוריה»).
 *
 * States: 0 tiles → renders nothing · 1 / many → one link each; the lit one
 * (data-active) has a primary ring and a primary name, and is a pressed
 * button that clears the category.
 *
 * Does NOT: own the group set (use-category-chips), filter the grid, or
 * scroll the page.
 *
 * Props:
 *   tiles: {key, label, image, glyphSource, href}[] — categoryTiles().
 *   activeKeys: Set<string> — the groups a home ?category= URL lights.
 *   onClear(key): a tap on a lit tile.
 */
export const HomeCategoryGrid = forwardRef(
  /**
   * @param {{ tiles: Array<{key: string, label: string, image: string|null, glyphSource: any, href: string, categoryIds: string[]}>, activeKeys: Set<string>, onClear: (key: string) => void }} props
   * @param {import("react").ForwardedRef<HTMLDivElement>} ref
   */
  function HomeCategoryGrid({ tiles, activeKeys, onClear }, ref) {
    const t = useTranslations();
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
        className="-mx-4 px-4 mb-4 flex gap-2.5 overflow-x-auto pt-1 pb-2 scrollbar-hide snap-x snap-proximity scroll-px-4 md:mx-0 md:px-0 md:pt-0 md:pb-0 md:overflow-visible md:grid md:grid-cols-6 lg:grid-cols-10 md:gap-4"
        data-testid="home-category-grid"
      >
        {tiles.map((tile, idx) => {
          const active = activeKeys.has(tile.key);
          const { glyph: LineArt, isFallback } = resolveCategoryGlyph(tile.glyphSource);
          const frame = [
            "relative overflow-hidden aspect-square rounded-lg md:rounded-md transition-shadow",
            active ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : "",
          ].join(" ");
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
                className={[
                  "pt-1.5 md:pt-2 font-headline-md font-bold leading-tight text-sm [overflow-wrap:anywhere] group-hover:underline decoration-accent decoration-1 underline-offset-4",
                  active ? "text-primary" : "text-text",
                ].join(" ")}
                data-testid="home-category-caption"
              >
                {tile.label}
              </span>
            </>
          );
          const shared = {
            "data-active": active ? "true" : "false",
            className: "group shrink-0 w-[76px] snap-start md:w-auto flex flex-col rounded-md focus-ring text-center md:text-start",
            "data-testid": "home-category-card",
            "data-key": tile.key,
          };
          if (active) {
            return (
              <Pressable key={tile.key} type="button" aria-pressed onClick={() => onClear(tile.key)} {...shared}>
                {body}
              </Pressable>
            );
          }
          return (
            // MEH-4088: no prefetch on sight; loaded on intent (MEH-2850).
            <Link
              key={tile.key}
              prefetch={false}
              {...intent(tile.href)}
              href={tile.href}
              onClick={() => trackEvent("home_category_filter", { category: tile.categoryIds })}
              {...shared}
            >
              {body}
            </Link>
          );
        })}
      </div>
    );
  },
);
