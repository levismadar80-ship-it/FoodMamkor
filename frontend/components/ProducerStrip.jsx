// @ts-check
"use client";

/**
 * Module:   ProducerStrip
 * Purpose:  One row of small business cards (photo, name, city, heart) under a
 *           heading, with card frames of the same size while it loads.
 * Touches:  nothing; the caller fetches the businesses.
 * Does NOT: decide who is in it, or stand in for ProducerCard, the full card
 *           of the lists.
 * Related:  home/HomeStaticBlocks.jsx («צפית לאחרונה», «המועדפים שלך»),
 *           components/EmptyPageBusinesses.jsx (the empty hub pages).
 * History:  MEH-1391 / MEH-2743 (in HomeStaticBlocks.jsx) · MEH-3080 follow-up,
 *           23/12: moved here when a second feature needed it.
 */

import { useState } from "react";
import Image from "next/image";
import { Leaf } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch";
import { optimizeCloudinary, IMAGE_RATIOS } from "@/lib/cloudinary";
import useScrollAffordance, { ScrollArrows } from "@/hooks/useScrollAffordance";
import SectionHeading from "@/components/ui/SectionHeading";
import { SkeletonBlock } from "@/components/Skeleton";
import { producerPath } from "@/lib/producer-path";
import CardHeart from "@/components/CardHeart";
import { BusinessCardActionSurface, BusinessCardPhoto } from "@/components/ui/BusinessCardMedia";
import { CARD_SURFACE } from "@/components/ui/cardSurface";
import { useCityLabel } from "@/lib/place-names-context";

// MEH-2743: the sizing classes the real card and the loading frame SHARE, so
// a card restyle cannot change one height without the other.
const STRIP_CARD = `shrink-0 w-[160px] ${CARD_SURFACE}`;
const STRIP_CARD_IMAGE = "w-full h-[100px] bg-green-50";
// Two lines like ProducerCard's name (line-clamp-2 + overflow-wrap:anywhere +
// dir="auto"), not one: a 160px card cut «בדיקת הזמנות AI 13/12» in the middle
// of the Latin run (15/12 review). min-h-10 = two text-sm lines, so every card
// in the strip keeps one height whether its name takes one line or two.
const STRIP_CARD_NAME = "font-headline-md font-bold text-sm leading-5 line-clamp-2 min-h-10 [overflow-wrap:anywhere]";
const STRIP_CARD_CITY = "text-xs truncate";
// 23/12/2026 (the empty hub pages): a rail on a phone, where the third card
// peeks in, and one row of equal columns from md. A 4:3 photo at both.
const GRID_COLS = { 3: "md:grid-cols-3", 4: "md:grid-cols-4" };
const LOOKS = {
  rail: {
    section: "max-w-7xl mx-auto px-4",
    list: "relative flex gap-4 overflow-x-auto pb-2 scrollbar-hide -mx-1 ps-1 after:content-[''] after:shrink-0 after:w-4",
    card: STRIP_CARD,
    photo: STRIP_CARD_IMAGE,
    frame: "w-full h-[100px]",
    ratio: /** @type {const} */ ("strip"),
    width: 320,
    sizes: "160px",
  },
  grid: {
    section: "",
    // eslint-disable-next-line structural/card-rail-owner -- EmptyPageBusinesses passes at most `cols` businesses, so the grid is one line
    list: "relative flex gap-3 overflow-x-auto pb-2 scrollbar-hide -mx-4 px-4 md:mx-0 md:px-0 md:grid md:gap-4 md:overflow-visible",
    card: `shrink-0 w-[152px] md:w-auto ${CARD_SURFACE}`,
    photo: "w-full aspect-[4/3] bg-green-50",
    frame: "w-full aspect-[4/3]",
    ratio: /** @type {const} */ ("card"),
    width: 640,
    sizes: "(min-width: 768px) 240px, 152px",
  },
};

/**
 * @param {{
 *   items: any[],
 *   heading: import("react").ReactNode,
 *   testIds: { section: string, placeholder: string, rail: string, card: string, image: string },
 *   layout?: "rail" | "grid",
 *   cols?: 3 | 4,
 *   sub?: string | null,
 *   tag?: string | null,
 *   action?: import("react").ReactNode,
 *   className?: string,
 *   placeholderCount?: number,
 *   prepaintScript?: string | null,
 * }} props `sub`: a line under the heading · `tag`: a third line on every card.
 */
export default function ProducerStrip({
  items, heading, testIds, layout = "rail", cols = 4, sub = null, tag = null,
  action = null, className = "", placeholderCount = 0, prepaintScript = null,
}) {
  // Hook must run unconditionally (rules of hooks) — before the empty-list return.
  const affordance = useScrollAffordance();
  const { scrollRef } = affordance;
  // MEH-1976: producer id → the image src that failed to load. Keyed rather
  // than a single boolean because these render inside a .map() — one shared
  // flag would blank every sibling when a single image 401s (MEH-1925).
  // Same rules-of-hooks constraint as `affordance` above: declared before the
  // early return, not after it.
  const cityLabel = useCityLabel();
  const [failedImgs, setFailedImgs] = useState({});
  const intent = useIntentPrefetch();
  if (!items.length && !placeholderCount) return null;
  // MEH-2743: still loading → the same section with empty card frames, so the
  // height matches the loaded strip (no jump when the real cards replace it).
  const placeholder = !items.length;
  const look = LOOKS[layout];
  // Three cards in a row for four would leave a hole at its end.
  const columns = items.length === 3 ? 3 : cols;
  const listClass = layout === "grid" ? `${look.list} ${GRID_COLS[columns]}` : look.list;
  // Pre-paint mode: hidden in the server HTML; the script after it may un-hide
  // it (suppressHydrationWarning covers that one attribute).
  const prepaint = placeholder && Boolean(prepaintScript);
  return (
    <>
      <section
        className={`${look.section} ${className}`.trim()}
        data-testid={placeholder ? testIds.placeholder : testIds.section}
        aria-busy={placeholder || undefined}
        hidden={prepaint || undefined}
        suppressHydrationWarning={prepaint || undefined}
      >
        <div className="flex items-baseline justify-between gap-4 mb-4">
          {sub ? (
            <div>
              <SectionHeading size="content">{heading}</SectionHeading>
              <p className="mt-1 text-sm text-fg-muted">{sub}</p>
            </div>
          ) : (
            <SectionHeading size={layout === "grid" ? "content" : "page"}>
              {heading}
            </SectionHeading>
          )}
          {action}
        </div>
        {/* MEH-1391: relative wrapper hosts the absolute arrow pair. */}
        <div className="relative">
          <ScrollArrows affordance={affordance} />
          <div
            ref={scrollRef}
            data-testid={testIds.rail}
            className={listClass}
          >
            {placeholder &&
              Array.from({ length: placeholderCount }, (_, i) => (
                <div
                  key={i}
                  aria-hidden="true"
                  className={`${look.card} skeleton-reveal`}
                >
                  <SkeletonBlock as="div" tone="brand" className={look.frame} />
                  <div className="p-2.5">
                    <p className={`${STRIP_CARD_NAME} invisible`}>&nbsp;</p>
                    <p className={`${STRIP_CARD_CITY} invisible`}>&nbsp;</p>
                    {tag && <p className={`${STRIP_CARD_CITY} invisible`}>&nbsp;</p>}
                  </div>
                </div>
              ))}
            {items.map((p) => {
            const href = producerPath(p);
            const imgSrc = optimizeCloudinary(p.images?.[0], { aspectRatio: IMAGE_RATIOS[look.ratio], width: look.width });
            const onPhoto = Boolean(imgSrc && failedImgs[p.id] !== imgSrc);
            return (
              <BusinessCardActionSurface key={p.id} className={`relative ${look.card}`} hasPhoto={onPhoto}>
                {/* Nothing on sight: three cards put ~130 KB of the business page into /events. */}
                <Link
                  prefetch={false}
                  {...intent(href)}
                  href={href}
                  data-testid={testIds.card}
                  className="block rounded-md transition group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
                >
                  <BusinessCardPhoto className={`relative ${look.photo} overflow-hidden`} data-testid={testIds.image}>
                    {imgSrc && onPhoto ? (
                      <Image
                        src={imgSrc}
                        alt={p.name}
                        fill
                        sizes={look.sizes}
                        className="object-cover group-hover:scale-105 transition duration-300"
                        onError={() => setFailedImgs((prev) => ({ ...prev, [p.id]: imgSrc }))}
                      />
                    ) : (
                      <div className="flex items-center justify-center h-full text-primary">
                        <Leaf size={32} aria-hidden="true" />
                      </div>
                    )}
                  </BusinessCardPhoto>
                  <div className="p-2.5">
                    <p className={`${STRIP_CARD_NAME} text-text`} dir="auto">{p.name}</p>
                    <p className={`${STRIP_CARD_CITY} text-fg-muted`}>{cityLabel(p.city)}</p>
                    {tag && <p className={`${STRIP_CARD_CITY} text-fg-muted`}>{tag}</p>}
                  </div>
                </Link>
                <CardHeart producer={p} />
              </BusinessCardActionSurface>
            );
            })}
          </div>
        </div>
      </section>
      {prepaint && <script dangerouslySetInnerHTML={{ __html: prepaintScript }} />}
    </>
  );
}
