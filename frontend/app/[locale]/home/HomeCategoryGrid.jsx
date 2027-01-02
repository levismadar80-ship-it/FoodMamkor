// @ts-check
"use client";

import Image from "next/image";
import { forwardRef, useState } from "react";
import { SquaresFour } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
// MEH-2163: the no-photo glyph AND its fallback come from the registry's total lookup.
import { resolveCategoryGlyph } from "@/lib/category-registry";
import { Link } from "@/i18n/navigation";
import { trackEvent } from "@/lib/analytics";
import CategoryDirectoryDialog from "@/components/CategoryDirectoryDialog";
import Pressable from "@/components/ui/Pressable";
import Box from "@/components/ui/Box";
import Heading from "@/components/ui/Heading";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch"; // MEH-3748

const FEATURED_CATEGORY_LIMIT = 6;

// MEH-4821: on a phone four and a half tiles fit, so the cut fifth says the row
// goes on (at a fixed 76px exactly four fitted a 375px screen). The 2rem is
// the four 8px gaps before the cut tile. The floor is in rem, so a name keeps
// its room when the reader's text is larger. From 480px the tile is 76px again.
// English names are longer, so an English tile keeps its 88px on every phone;
// three and a half fit there, and the cut one says the same.
const PHONE_TILE_WIDTH = "w-[max(4.375rem,calc((100%-2rem)/4.5))] min-[480px]:max-md:rtl:w-[max(76px,4.75rem)] max-md:ltr:w-[max(88px,5.5rem)] md:w-auto";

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
 * Layout (mobile preview review, 15/12): the shelf shows the first
 * FEATURED_CATEGORY_LIMIT tiles (phone: one swipeable row; from md an equal
 * grid row), and «כל הקטגוריות» opens every tile in a dialog (a bottom sheet
 * on the phone). A tile's href comes from hrefFor, so it keeps the chosen
 * town, fulfilment and days.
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
 *   tiles: {key, label, image, glyphSource, categoryIds}[] — categoryTiles().
 *   activeKeys: Set<string> — the groups a home ?category= URL lights.
 *   hrefFor(key): the list page a tile opens.
 *   onClear(key): a tap on a lit tile (optional; without it a lit tile stays a link).
 */
export const HomeCategoryGrid = forwardRef(
  /**
   * @param {{ tiles: Array<{key: string, label: string, image: string|null, glyphSource: any, categoryIds?: string[]}>, activeKeys: Set<string>, hrefFor: (key: string) => string, onClear?: (key: string) => void }} props
   * @param {import("react").ForwardedRef<HTMLDivElement>} ref
   */
  function HomeCategoryGrid({ tiles, activeKeys, hrefFor, onClear }, ref) {
    const t = useTranslations();
    const [open, setOpen] = useState(false);
    if (tiles.length === 0) return null;
    const all = t("producers.filters.category_all");
    return (
      <>
        <div ref={ref} data-chat-hide="" className="mt-2 pb-4 min-w-0" data-testid="home-category-grid">
          <Heading level={3} className="sr-only">{t("search.hero.section_categories")}</Heading>
          {/* «כל הקטגוריות» is the shelf's last tile on every width (Sapir
              15/12, Wolt, phone first). Desktop had it as a lone pill in a row
              of its own above the tiles; the full pass of 15/12 found that row
              orphaned, so desktop now ends the tile row the same way. */}
          {/* p-1 keeps a lit tile's ring inside the scrollport; scroll-px-1 makes the
              row rest at scroll 0. Without it the snap pulled the row by those
              4px, and Chrome counted a 254px jump when the HTML arrived in
              pieces (e2e/flows/64). -mx-1: the tiles keep the page's edge. */}
          {/* md: seven columns, one per tile, so the last is never alone on a
              second line (26/12). */}
          <div role="group" aria-label={t("producers.filters.category_label")}
            // eslint-disable-next-line structural/card-rail-owner -- seven tiles at most, and both grids hold seven or more columns
            className="relative -mx-1 flex min-w-0 snap-x snap-proximity scroll-px-1 gap-2 overflow-x-auto p-1 min-[480px]:gap-3 md:mx-0 [scrollbar-width:thin] md:grid md:grid-cols-7 md:gap-4 lg:grid-cols-10"
            data-testid="home-category-shelf">
            <CategoryTiles tiles={tiles.slice(0, FEATURED_CATEGORY_LIMIT)} activeKeys={activeKeys} hrefFor={hrefFor} onClear={onClear} />
            <Pressable type="button" data-replay-tap="" aria-haspopup="dialog" onClick={(event) => { event.currentTarget.focus({ preventScroll: true }); setOpen(true); }}
              className={`group flex ${PHONE_TILE_WIDTH} min-w-0 shrink-0 snap-start flex-col rounded-md text-center focus-ring`}
              data-testid="home-all-categories-tile">
              <Box as="span" tone="white" corner="card" bare className="grid aspect-square place-items-center text-primary" aria-hidden="true">
                <SquaresFour size={32} />
              </Box>
              <span className="pt-1.5 md:pt-2 font-headline-md text-sm font-bold leading-tight text-text [overflow-wrap:anywhere]">{all}</span>
            </Pressable>
          </div>
        </div>
        <CategoryDirectoryDialog open={open} onClose={() => setOpen(false)} title={all}>
          <div className="grid grid-cols-3 gap-3" data-testid="home-category-directory-grid">
            <CategoryTiles tiles={tiles} activeKeys={activeKeys} hrefFor={hrefFor} directory
              onClear={onClear ? (key) => { setOpen(false); onClear(key); } : undefined} onNavigate={() => setOpen(false)} />
          </div>
        </CategoryDirectoryDialog>
      </>
    );
  },
);

/**
 * The tile's photo, or the category's own line drawing when it has none or the photo failed.
 * @param {{ tile: { image: string|null, glyphSource: any }, frame: string, directory: boolean, priority: boolean, failed: boolean, onFail: () => void }} props
 */
function TilePicture({ tile, frame, directory, priority, failed, onFail }) {
  if (tile.image && !failed) {
    return (
      <span className={frame} data-testid="home-category-image-frame">
        <Image
          data-testid="home-category-image"
          src={tile.image}
          alt=""
          fill
          sizes={directory ? "(min-width: 600px) 145px, 29vw" : "(min-width: 1024px) 112px, (min-width: 768px) 16vw, (min-width: 480px) 76px, 19vw"}
          className="object-cover transition-transform duration-base ease-quart motion-safe:group-hover:scale-105"
          priority={priority}
          onError={onFail}
        />
      </span>
    );
  }
  const { glyph: LineArt, isFallback } = resolveCategoryGlyph(tile.glyphSource);
  return (
    <span className={["grid place-items-center bg-background text-primary", frame].join(" ")} data-testid="home-category-image-frame">
      {isFallback ? (
        <LineArt weight="thin" className="w-12 h-12 max-w-[50%] max-h-[50%]" aria-hidden="true" />
      ) : (
        <LineArt className="w-12 h-12 max-w-[50%] max-h-[50%]" aria-hidden="true" />
      )}
    </span>
  );
}

/**
 * @param {{ tiles: Array<{key: string, label: string, image: string|null, glyphSource: any, categoryIds?: string[]}>, activeKeys: Set<string>, hrefFor: (key: string) => string, onClear?: (key: string) => void, directory?: boolean, onNavigate?: () => void }} props
 */
function CategoryTiles({ tiles, activeKeys, hrefFor, onClear, directory = false, onNavigate }) {
  const intent = useIntentPrefetch();
  // The URL can be valid yet fail at the image optimizer/CDN. Reuse the
  // category's existing no-photo glyph for that URL only; a changed photo
  // should be tried normally, and another category must stay unaffected.
  const [failedImages, setFailedImages] = useState(/** @type {Map<string, string|null>} */ (new Map()));
  return (
    <>
        {tiles.map((tile, idx) => {
          const active = activeKeys.has(tile.key);
          const frame = [
            "relative overflow-hidden aspect-square rounded-lg md:rounded-md transition-shadow",
            active ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : "",
          ].join(" ");
          const href = hrefFor(tile.key);
          const shared = {
            className: [
              "group min-w-0 flex flex-col rounded-md focus-ring text-center",
              directory ? "" : `${PHONE_TILE_WIDTH} shrink-0 snap-start`,
            ].join(" "),
            "data-testid": directory ? "home-category-directory-card" : "home-category-card",
            "data-key": tile.key,
            "data-active": active ? "true" : "false",
            "data-category-active": active ? "true" : undefined,
          };
          const body = (
            <>
                <TilePicture tile={tile} frame={frame} directory={directory} priority={!directory && idx < 2}
                  failed={failedImages.get(tile.key) === tile.image}
                  onFail={() => setFailedImages((prior) => new Map(prior).set(tile.key, tile.image))} />
                <span
                  className={[
                    "pt-1.5 md:pt-2 font-headline-md font-bold leading-tight text-sm [overflow-wrap:anywhere] group-hover:underline decoration-accent",
                    active ? "text-primary" : "text-text",
                    // «ירקות ופירות» is 76px: it uses half the gap on each side
                    // and stays on one line, so the row grows no taller.
                    directory ? "" : "max-[479px]:-mx-1",
                  ].join(" ")}
                  data-testid="home-category-caption"
                  title={tile.label}
                >
                  {tile.label}
                </span>
            </>
          );
          // 13/12: the one lit tile (a home ?category= URL) is a pressed button
          // that clears it, as a second tap did before.
          if (active && onClear) {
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
              href={href}
              prefetch={false}
              {...intent(href)}
              {...(onNavigate ? { onNavigate } : {})}
              onClick={() => trackEvent("home_category_filter", { category: tile.categoryIds ?? [] })}
              {...shared}
            >
              {body}
            </Link>
          );
        })}
    </>
  );
}
