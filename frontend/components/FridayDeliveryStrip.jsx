// @ts-check
"use client";

import { useEffect, useState } from "react";
import BusinessLink from "@/components/BusinessLink";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { Truck } from "@phosphor-icons/react";
import { optimizeCloudinary, IMAGE_RATIOS } from "@/lib/cloudinary";
import api from "@/lib/api";
import { DELIVERY_DAYS } from "@/lib/delivery-days";
import useScrollAffordance, { ScrollArrows } from "@/hooks/useScrollAffordance";
import { SkeletonBlock } from "@/components/Skeleton";
import { producerPath } from "@/lib/producer-path";
import { useCityLabel } from "@/lib/place-names-context";
import Heading from "@/components/ui/Heading";
import { surfaceLook } from "@/components/ui/surface-look";
import Box from "@/components/ui/Box";

function ProducerMiniCard({ producer }) {
  // Strings live under group_buys.friday_delivery (today/title/title_alt) —
  // the prior producer.friday_delivery namespace never existed in the JSONs,
  // so the strip rendered raw key-path fallbacks (bug found in PR #1061).
  const t = useTranslations("group_buys.friday_delivery");
  const cityLabel = useCityLabel();
  // MEH-1229: the 2nd arg is an options object, not a transform string — the
  // old string arg was silently ignored (only f_auto,q_auto shipped, no crop).
  const img = producer.images?.[0]
    ? optimizeCloudinary(producer.images[0], { aspectRatio: IMAGE_RATIOS.strip, width: 320 })
    : null;
  // MEH-1976: a URL that exists but fails to load (the MEH-1925 Cloudinary
  // 401) is not the same as no URL — without this the `img ?` branch below
  // renders a broken glyph. Falling back to the SAME cell the empty state
  // uses keeps each surface's locked no-photo design authoritative.
  // Derived during render rather than reset in an effect: the state holds the
  // src that failed, so a new `img` makes this false on its own.
  const [failedSrc, setFailedSrc] = useState(null);
  const imgError = failedSrc !== null && failedSrc === img;

  // No aria-label: it hid "today" and the town from a screen reader, and a name
  // must hold the words on the card (WCAG 2.5.3). The photo adds nothing to it.
  return (
    <Box as={BusinessLink} press tone="white"
      href={producerPath(producer)}
      className="flex-shrink-0 w-36 overflow-hidden group"
    >
      <div className="relative h-24 bg-green-50">
        {img && !imgError ? (
          <Image src={img} alt="" fill className="object-cover group-hover:scale-105 transition-transform duration-base ease-quart" sizes="144px" onError={() => setFailedSrc(img)} />
        ) : (
          <div aria-hidden="true" className="w-full h-full flex items-center justify-center text-2xl text-primary/40 font-headline-md">
            {(producer.name || "?")[0]}
          </div>
        )}
        <span className={`${surfaceLook("solid", "round")} absolute top-1.5 end-1.5 inline-flex items-center gap-0.5 text-2xs font-bold px-1.5 py-0.5 leading-none`}>
          <Truck size={12} weight="fill" aria-hidden="true" />{t("today")}
        </span>
      </div>
      <div className="px-2 py-1.5">
        {/* Whole, a finger has no hover to read the rest. Two lines are kept for every
            name, as in the skeleton, so a name that wraps moves nothing below. */}
        <p className="min-h-10 md:min-h-8 text-xs font-semibold text-text [overflow-wrap:anywhere] own-direction">{producer.name}</p>
        {/* MEH-3001: always one line, so every card matches the skeleton's height */}
        <p className="text-xs text-fg-muted truncate">{cityLabel(producer.city) || "\u00a0"}</p>
      </div>
    </Box>
  );
}

// Same outer box as the real strip (py-4, title row, w-36 cards of h-24 +
// two text lines), so swapping it for the loaded strip moves nothing.
const SKELETON_CARDS = 6;
export function FridayStripSkeleton() {
  return (
    <section
      className="bg-background border-b border-border py-4 px-4"
      aria-hidden="true"
      data-testid="friday-delivery-strip-skeleton"
    >
      <div className="max-w-[78rem] mx-auto">
        <div className="flex items-center gap-2 mb-3">
          <SkeletonBlock as="div" className="h-6 w-48 rounded" />
        </div>
        <div className="flex gap-3 overflow-hidden pb-2">
          {Array.from({ length: SKELETON_CARDS }, (_, i) => (
            <Box tone="white" key={i} className="skeleton-reveal flex-shrink-0 w-36 overflow-hidden">
              <SkeletonBlock as="div" tone="brand" className="h-24" />
              <div className="px-2 py-1.5 space-y-1">
                <SkeletonBlock as="div" className="h-10 md:h-8 w-24 rounded" />
                <SkeletonBlock as="div" className="h-4 md:h-3 w-16 rounded" />
              </div>
            </Box>
          ))}
        </div>
      </div>
    </section>
  );
}

const STRIP_MAX = 12;

/**
 * @param {{ city?: string, onVisibilityChange?: (v: boolean) => void, initialProducers?: object[] | null }} props
 * `initialProducers` (MEH-3860): the nationwide list the home server fetched.
 * With it the strip paints its cards in the first HTML (no skeleton), and a
 * city with no Friday delivery keeps showing it instead of collapsing.
 * An EMPTY list means the server found none when it rendered: the strip draws
 * nothing and holds no slot, and still asks the API quietly, in case the
 * cached page is older than a business that now delivers on Friday.
 */
export default function FridayDeliveryStrip({ city, onVisibilityChange, initialProducers = null }) {
  // Same namespace note as ProducerMiniCard above.
  const t = useTranslations("group_buys.friday_delivery");
  const cityLabel = useCityLabel();
  const hasInitial = Array.isArray(initialProducers) && initialProducers.length > 0;
  // MEH-3860: the server rendered with none, so no skeleton (it would collapse).
  const quiet = Array.isArray(initialProducers) && initialProducers.length === 0;
  // The last list the API answered, and the city it was for ("" = nationwide).
  const [fetched, setFetched] = useState(/** @type {{ city: string, list: object[] } | null} */ (null));
  // MEH-3001: the strip used to appear only after its fetch returned, pushing
  // the page ~220px down on Thursday evening / Friday morning. Until the fetch
  // settles, a same-shaped skeleton holds the space (Sapir's pick, 12/11).
  const [settled, setSettled] = useState(false);
  const loaded = hasInitial || settled;
  // MEH-1391: desktop scroll arrows via the shared hook. The previous
  // local scrollRef was attached but never read — the hook's ref
  // replaces it (same element, now actually consumed).
  const affordance = useScrollAffordance();
  const { scrollRef } = affordance;

  useEffect(() => {
    // MEH-2759: businesses that DELIVER ON FRIDAY (an explicit שישי row in
    // their delivery days — producer_listing._delivery_day_condition), instead
    // of the owner-ticked «זמין היום» state, which is no longer writable.
    // The default listing already hides on_vacation.
    // DELIVERY_DAYS is sun→sat, so index 5 is שישי (the backend vocabulary).
    // MEH-3860: with no city, the server already sent the nationwide list.
    if (hasInitial && !city) return;
    const params = { delivery_day: DELIVERY_DAYS[5], page_size: STRIP_MAX };
    if (city) params.delivery_city = city;
    let live = true; // a slow answer for the town before this one is dropped
    // No reset here: on a city change the old strip stays up until the new
    // list arrives, instead of flashing back to the skeleton.
    api
      .get("/producers", { params })
      .then((res) => {
        if (live) setFetched({ city: city || "", list: (res.data || []).slice(0, STRIP_MAX) });
      })
      .catch(() => { /* the strip stays empty and settles; lib/api.js reported a 5xx */ })
      .finally(() => live && setSettled(true));
    return () => {
      live = false;
    };
  }, [city, hasInitial]);

  // MEH-3860: with the server's list, a city's own list wins only when it has
  // cards; a city with none shows the nationwide cards (no chip), so the strip
  // the first paint showed never collapses or names the wrong city.
  const cityList = hasInitial && city && fetched && fetched.list.length > 0 ? fetched : null;
  const producers = hasInitial
    ? cityList?.list ?? initialProducers.slice(0, STRIP_MAX)
    : fetched?.list ?? [];
  const shownCity = hasInitial ? cityList?.city ?? "" : fetched?.city ?? "";

  // MEH-879: report show-state up to the homepage banner single-slot so
  // lower-precedence banners (Holiday, Location) can yield to this strip.
  const visible = producers.length > 0;
  // MEH-3001: the skeleton holds the slot too, so a Holiday/Location banner
  // does not render beside it and then yield when the list arrives.
  const holdsSlot = (!loaded && !quiet) || visible;
  useEffect(() => {
    onVisibilityChange?.(holdsSlot);
  }, [holdsSlot, onVisibilityChange]);

  if (!loaded) return quiet ? null : <FridayStripSkeleton />;
  if (!visible) return null;

  return (
    <section
      className="bg-background border-b border-border py-4 px-4"
      aria-label={t("title")}
      // MEH-991: VRT hides this weekday-dependent strip via injected CSS (e2e/visual/parity.css)
      data-testid="friday-delivery-strip"
      // DO NOT pin dir here — the strip follows <html dir> so /en reads LTR
      // (useScrollAffordance resolves the nearest [dir] for its arrows).
    >
      <div className="max-w-[78rem] mx-auto">
        <div className="flex items-center gap-2 mb-3">
          <Truck size={20} weight="fill" className="text-primary" aria-hidden="true" />
          <Heading level={2} size={4}>
            {t("title_alt")}
          </Heading>
          {shownCity && (
            <span className="text-sm text-fg-muted">
              {cityLabel(shownCity)}
            </span>
          )}
        </div>
        {/* MEH-1391: relative wrapper hosts the absolute arrow pair. */}
        <div className="relative">
          <ScrollArrows affordance={affordance} />
          <div
            ref={scrollRef}
            className="relative flex gap-3 overflow-x-auto pb-2 scrollbar-hide"
            style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
          >
            {producers.map((p) => (
              <ProducerMiniCard key={p.id} producer={p} />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
