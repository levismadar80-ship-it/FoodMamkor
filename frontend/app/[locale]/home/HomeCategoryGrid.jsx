// @ts-check
"use client";

import Image from "next/image";
import { forwardRef, useId, useState } from "react";
import { CaretDown, SquaresFour, X } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
// MEH-2163: the no-photo glyph AND its fallback come from the registry's total lookup.
import { resolveCategoryGlyph } from "@/lib/category-registry";
import { Link } from "@/i18n/navigation";
import Dialog from "@/components/ui/Dialog";
import Pressable from "@/components/ui/Pressable";

const FEATURED_CATEGORY_LIMIT = 6;

/** A compact shelf for quick browsing and an uncapped directory on demand. */
export const HomeCategoryGrid = forwardRef(
  /**
   * @param {{ tiles: Array<{key: string, label: string, image: string|null, glyphSource: any}>, activeKeys: Set<string>, hrefFor: (key: string) => string, actions?: import("react").ReactNode }} props
   * @param {import("react").ForwardedRef<HTMLDivElement>} ref
   */
  function HomeCategoryGrid({ tiles, activeKeys, hrefFor, actions }, ref) {
    const t = useTranslations();
    const [open, setOpen] = useState(false);
    const titleId = useId();
    if (tiles.length === 0) return null;
    const all = t("producers.filters.category_all");
    return (
      <>
        <div ref={ref} data-chat-hide="" className="mt-2 pb-4 min-w-0" data-testid="home-category-grid">
          <div className={`flex items-center gap-2 ${actions ? "justify-between md:justify-end" : "justify-end"}`} data-testid="home-category-actions">
            <h3 className="sr-only">{t("search.hero.section_categories")}</h3>
            {/* A horizontal shelf may hide cards even when it contains every category. */}
            <Pressable type="button" aria-haspopup="dialog" onClick={(event) => { event.currentTarget.focus({ preventScroll: true }); setOpen(true); }}
              className="group focus-ring inline-flex min-h-11 shrink-0 items-center rounded-full text-primary"
              data-testid="home-all-categories">
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-primary/30 bg-surface px-2.5 py-1.5 text-sm font-semibold group-hover:border-primary group-hover:bg-primary/5">
                <SquaresFour size={16} aria-hidden="true" />
                {all}
                <CaretDown size={12} weight="bold" aria-hidden="true" />
              </span>
            </Pressable>
            {actions}
          </div>
          <div className="flex min-w-0 snap-x snap-proximity gap-3 overflow-x-auto p-1 [scrollbar-width:thin] md:grid md:grid-cols-6 md:gap-4 lg:grid-cols-10"
            data-testid="home-category-shelf">
            <CategoryTiles tiles={tiles.slice(0, FEATURED_CATEGORY_LIMIT)} activeKeys={activeKeys} hrefFor={hrefFor} />
          </div>
        </div>
        <Dialog open={open} onClose={() => setOpen(false)} mobileSheet size="lg" labelledBy={titleId}
          testId="home-category-directory">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 id={titleId} className="font-headline-md text-xl font-bold text-text">{all}</h2>
            <Pressable data-autofocus type="button" onClick={() => setOpen(false)} aria-label={t("common.aria.close")}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-text hover:bg-background-alt focus-ring">
              <X size={20} aria-hidden="true" />
            </Pressable>
          </div>
          <div className="grid grid-cols-3 gap-3" data-testid="home-category-directory-grid">
            <CategoryTiles tiles={tiles} activeKeys={activeKeys} hrefFor={hrefFor} directory onNavigate={() => setOpen(false)} />
          </div>
        </Dialog>
      </>
    );
  },
);

/**
 * @param {{ tiles: Array<{key: string, label: string, image: string|null, glyphSource: any}>, activeKeys: Set<string>, hrefFor: (key: string) => string, directory?: boolean, onNavigate?: () => void }} props
 */
function CategoryTiles({ tiles, activeKeys, hrefFor, directory = false, onNavigate }) {
  return (
    <>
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
              {...(onNavigate ? { onNavigate } : {})}
              className={[
                "group min-w-0 flex flex-col rounded-md focus-ring text-center",
                directory ? "" : "w-[max(76px,4.75rem)] shrink-0 snap-start md:w-auto",
              ].join(" ")}
              data-testid={directory ? "home-category-directory-card" : "home-category-card"}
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
                    sizes={directory ? "(min-width: 600px) 145px, 29vw" : "(min-width: 1024px) 112px, (min-width: 768px) 16vw, 76px"}
                    className="object-cover transition-transform duration-base ease-quart motion-safe:group-hover:scale-105"
                    priority={!directory && idx < 2}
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
    </>
  );
}
