// @ts-check
"use client";

import Image from "next/image";
import { forwardRef } from "react";
import { useTranslations } from "next-intl";
// MEH-2163: the no-photo glyph AND its fallback come from the registry's total lookup.
import { resolveCategoryGlyph } from "@/lib/category-registry";
import { Link } from "@/i18n/navigation";

/** Photo tiles browse the category in the dedicated result list; the compact
 * row owns in-place refinements. A grid shows complete images at every
 * width, and names remain visible instead of being clipped or abbreviated. */
export const HomeCategoryGrid = forwardRef(
  /**
   * @param {{ tiles: Array<{key: string, label: string, image: string|null, glyphSource: any}>, activeKeys: Set<string>, hrefFor: (key: string) => string }} props
   * @param {import("react").ForwardedRef<HTMLDivElement>} ref
   */
  function HomeCategoryGrid({ tiles, activeKeys, hrefFor }, ref) {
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
        className="mt-3 mb-4 grid grid-cols-3 gap-x-3 gap-y-3 md:grid-cols-6 lg:grid-cols-10 md:gap-4"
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
            <Link
              key={tile.key}
              href={hrefFor(tile.key)}
              prefetch={false}
              className="group min-w-0 flex flex-col rounded-md focus-ring text-center md:text-start"
              data-testid="home-category-card"
              data-key={tile.key}
              data-category-active={active ? "true" : undefined}
            >
              {tile.image ? (
                <span className={frame} data-testid="home-category-image-frame">
                  <Image
                    data-testid="home-category-image"
                    src={tile.image}
                    alt=""
                    fill
                    sizes="(min-width: 1024px) 112px, (min-width: 768px) 16vw, 32vw"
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
                title={tile.label}
              >
                {tile.label}
              </span>
            </Link>
          );
        })}
      </div>
    );
  },
);
