// @ts-check
"use client";

import { useEffect, useLayoutEffect, useRef, useState, ViewTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
// MEH-3076: the category name follows the locale (category_names.<slug>).
import { categoryLabel } from "@/lib/category-label";
import { resolveCategoryGlyph } from "@/lib/category-registry";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import Image from "next/image";
import dynamic from "next/dynamic";
import { optionalChunk } from "@/lib/optional-chunk";
import BadgeRow, { resolveBadgeLabel } from "./BadgeRow";
import CardFulfillmentLine from "./CardFulfillmentLine";
import TrustBadge from "./TrustBadge";
import CardWords from "./CardWords";
import CardPhotoStatus from "./CardPhotoStatus";
import OfferBadge, { freeDeliveryThreshold, isPhotoOffer } from "./OfferBadge";
import { optimizeCloudinary, previewPhotoUrl, IMAGE_RATIOS } from "@/lib/cloudinary";
import { getOrderWindowStatus } from "@/lib/order-window-status";
import { resolveDeliveryFee } from "@/lib/delivery-fee";
// MEH-1880: imported from the producer PAGE's lib on purpose. The card shows
// the same status, in the same words, as the page header — a second copy here
// would be two owners for one status, and they would drift on the first change.
// Nothing is mutated there; this is a read-only reuse of pure helpers.
import { resolveHeaderStatus } from "@/app/[locale]/producer/[id]/lib/order-status";
import { getOpeningSoonDate } from "@/app/[locale]/producer/[id]/lib/producer-format"; // + MEH-4571
import { israelToday } from "@/lib/israel-date";
import { useUserLocation } from "@/lib/user-location";
import { haversineKm, approxKm } from "@/lib/distance";
import { useCardPrefetch } from "@/lib/use-card-prefetch";
import { producerPoints } from "@/lib/producer-points";
import { cardBadges, badgeCount } from "@/lib/badges";
import { useBadgeCopy } from "@/lib/use-badge-copy";
import { badgeIcon } from "@/lib/chip-icons";
import { deriveAvailability } from "@/lib/availability";
import Popover from "@/components/ui/Popover";
import Avatar from "@/components/ui/Avatar";
import Seed from "@/components/brand/Seed";
import { seedColorFor } from "@/lib/brand-seeds";
import { producerPath } from "@/lib/producer-path";
import useIsraelToday, { useNow } from "@/lib/use-israel-today";
import useImageLoads from "@/lib/use-image-loads";
import { PHOTO_FLIGHT_CLASS, usePhotoFlight } from "@/lib/use-photo-flight";
import { TAGLINE_MAX } from "@/lib/business-text-limits";
import { addsCardFact } from "@/lib/producer-card-tagline";
import Pressable from "@/components/ui/Pressable";
import CardHeart from "./CardHeart";
import { useIsLargeCard } from "@/lib/card-view";
import { CARD_SURFACE, CARD_SURFACE_HOVER } from "@/components/ui/cardSurface";
import { BusinessCardActionSurface, BusinessCardPhoto } from "@/components/ui/BusinessCardMedia";

// The large card's photos are a strip a finger scrolls. Safari on an iPhone drops
// the swipe when a box around the strip changes its opacity under the finger, so
// there only the words answer the press (scripts/ios-sim/side_swipe_check.py).
const pressedLook = (large) => (large ? "active:[&>[data-row-card-body]]:opacity-95" : "active:opacity-95");

// Only the large card on a phone turns its photos, so its code comes with it.
const CardPhotoSwipe = dynamic(optionalChunk(() => import("./CardPhotoSwipe"), "CardPhotoSwipe"), { ssr: false });

/**
 * @param {object} props
 * @param {boolean} [props.startCornerControl] MEH-2844 (Sapir 08/11): the
 *   caller puts its own control in the card's top-START corner (e.g. the
 *   «עדכונים» bell on /favorites). Both top corners then hold a control — the
 *   heart at end, the caller's at start — and the controls win: the no-photo
 *   plate shows no seed at all.
 */
// MEH-2856: measure before paint in the browser; plain effect on the server
// (useLayoutEffect warns there). REUSES: components/ui/Tooltip.jsx:36.
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

// MEH-991 (CARD-09) v4 LOCK: never more than 2 visible badges on a card.
const BADGE_STRIP_MAX = 2;
// MEH-4088: the loading preview is blurred (blur-md), so the optimizer's
// smallest copies are enough: 32 CSS px asks for the 64px copy on a 1.75x phone.
const PREVIEW_SIZES = "32px";

/**
 * MEH-2856: how many badges fit on the card's ONE badge line.
 *
 * `lineRef` is the no-wrap group holding the badge pills and «+N». Starts at
 * today's count (min(2, earned)) — that is also the SSR / no ResizeObserver
 * answer — and, before paint, drops one badge at a time while the group
 * overflows (scrollWidth past its own capped width). «+N» is inside the group,
 * so its width is in the measurement: when a badge moves into «+N» the chip
 * appears and the check runs again. Never below 1 — a single badge that is
 * still too wide breaks inside itself (MEH-2849) instead. Beside an offer
 * (`hasLead`) one badge at most, and none while the offer is cut. When the card's
 * width changes (rotation, grid change, text zoom reflow) the count resets to
 * the cap and settles again.
 */
function useBadgesThatFit(lineRef, earned, hasLead) {
  const cap = Math.min(hasLead ? 1 : BADGE_STRIP_MAX, earned);
  const least = hasLead ? 0 : 1;
  const [fit, setFit] = useState({ cap, shown: cap });
  // A different badge set (new producer prop) starts over from the cap —
  // reset during render, so the layout effect below measures the new set
  // before paint instead of a stale count flashing first.
  if (fit.cap !== cap) setFit({ cap, shown: cap });
  const { shown } = fit;
  useIsomorphicLayoutEffect(() => {
    const el = lineRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const lead = el.querySelector("[data-photo-lead]");
    // An offer that needs its second line gets the width: the badges go into «+N».
    const leadWraps = lead !== null && lead.clientHeight > parseFloat(getComputedStyle(lead).lineHeight) * 1.5;
    if (shown > least && (leadWraps || el.scrollWidth > el.clientWidth + 1)) {
      // Idempotent step (from the count this render measured, not "one less
      // than whatever is queued"): StrictMode runs this effect twice against
      // the same DOM, and a relative step took 2 → 1 → 0 pills.
      setFit((f) => (f.shown === shown ? { ...f, shown: shown - 1 } : f));
    }
  });
  useEffect(() => {
    // The photo box the strip is pinned to (line → strip → photo box).
    const line = lineRef.current;
    const host = line?.parentElement?.parentElement;
    if (!host || typeof ResizeObserver === "undefined") return undefined;
    // Start over from the cap when the room changes (card width) or the text
    // size does (browser text size, Android font scale — the root rem). The
    // first pill is observed only as the trigger for a text-size change: the
    // card's width does not move when only the font grows, and nothing else
    // re-renders the card. The reset itself keys on the root font size, never
    // on the pill's width — a lone pill shrinks to the card when the count
    // drops, and resetting on that would loop 2 → 1 → 2 (MEH-2856, the 200%
    // text E2E caught the stale fit).
    const rootPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 0;
    let lastWidth = null;
    let lastRootPx = rootPx();
    const ro = new ResizeObserver(() => {
      const width = host.clientWidth;
      const fontPx = rootPx();
      if ((lastWidth !== null && width !== lastWidth) || fontPx !== lastRootPx) {
        setFit((f) => ({ ...f, shown: f.cap }));
      }
      lastWidth = width;
      lastRootPx = fontPx;
    });
    ro.observe(host);
    const pill = line.querySelector("[data-badge]");
    if (pill) ro.observe(pill);
    return () => ro.disconnect();
  }, [lineRef]);
  return Math.min(shown, cap);
}

/**
 * The order total a card says delivery is free from.
 * Sapir 26/12: under «משלוח חינם» a card stated only the fee for a business
 * whose terms say free from an order total (the filter counts that, MEH-4074).
 * The business's own threshold reaches the card too. MEH-4821: it already
 * holds an offer counted in shekels (the lower of the two, as an order is
 * charged), so the offer itself is read only for one in units, litres or kilos.
 * Not when a delivery city sets a different total of its own: the card has
 * no city, so it would promise a total that holds in none of them.
 * @param {any} producer @param {any} today
 */
function cardFreeAbove(producer, today) {
  const offer = freeDeliveryThreshold(producer.active_offer, today);
  if (offer && offer.unit !== "ils") return offer;
  const own = producer.free_delivery_above;
  if (own == null || producer.delivery_fee === 0) return null;
  const areas = producer.delivery_nationwide ? [] : (producer.delivery_areas ?? []);
  const differs = areas.some((/** @type {any} */ area) => area?.free_delivery_above != null && area.free_delivery_above !== own);
  return differs ? null : { value: own, unit: "ils" };
}

/**
 * MEH-4870: «הזמנה עד» on the holiday pages; no other list passes it.
 * @param {{ line: { text: string, closed: boolean } | null }} props
 */
/** @param {{ producer: import("@/types/entities").ProducerSummary, active?: boolean, onClick?: (producer: import("@/types/entities").ProducerSummary) => void, referrer?: string, highlightQuery?: string, searchTerm?: string, startCornerControl?: import("react").ReactNode, imagePriority?: "high" | "eager", imageDecoding?: "sync", orderByLine?: { text: string, closed: boolean } | null, statedBadges?: string[], statedCategory?: number | string }} props `statedBadges`: badge keys the list's title already says, left off its cards (lib/badges.js cardBadges). `statedCategory`: the same for the id of the category the title names; a card whose own category is another one still says it */
export default function ProducerCard({ producer, active, onClick, referrer, highlightQuery = null, searchTerm = null, startCornerControl = false, imagePriority = undefined, imageDecoding = undefined, orderByLine = null, statedBadges = undefined, statedCategory = undefined }) {
  const t = useTranslations();
  const tMap = useTranslations("map.producer_card");
  const locale = useLocale();
  // MEH-3968: a nationwide business's rows are zones on other terms; the
  // page's top line leaves them out (MEH-3511), so the card does too.
  const cardFee = resolveDeliveryFee(
    producer.delivery_fee,
    producer.delivery_nationwide ? [] : producer.delivery_areas,
  );
  // MEH-2676: a free-delivery offer with a threshold moves into the delivery
  // row instead of a chip. MEH-2744: that row then shows only the threshold.
  // MEH-3861: the same Israel day OfferBadge reads, so card and chip agree.
  const today = useIsraelToday();
  const freeAbove = cardFreeAbove(producer, today);
  // Same namespace BadgeRow.jsx and KashrutBadgeStrip.jsx:115 use, so the
  // overflow rows read the identical `kashrut.badges.*.label` strings the
  // visible pills and the detail page read.
  const tKashrut = useTranslations("kashrut");
  const withBadgeCopy = useBadgeCopy();
  const router = useRouter();
  // MEH-3508: no plate lift (MEH-2584 stripLift stays gone) — the photo
  // strip is one line, and the no-photo plate's pb-12/sm:pb-14 clears it.
  // MEH-2856: the badge pills + «+N» sit in this one-line group.
  const badgeLineRef = useRef(null);
  // MEH-3508: the photo strip is again the +N popover's and the badge
  // tooltips' collision boundary (as before MEH-3321): the overlay prefers
  // ABOVE it, which is open photo space.
  const badgeStripRef = useRef(null);
  // MEH-3987: a dated badge (kashrut) is judged by the shared "now", never by
  // the clock read in render.
  const now = useNow();
  const earnedBadges = badgeCount(producer, now, statedBadges);
  // The offer is the first pill on the photo (Sapir 28/12). The recognition
  // tier (4) stands there when there is none; the business page has it always.
  const showsOffer = isPhotoOffer(producer.active_offer, today);
  const showTrust = !showsOffer && producer.trust_tier === 4;
  const hasLead = showsOffer || showTrust;
  const shownBadges = useBadgesThatFit(badgeLineRef, earnedBadges, hasLead);
  const hiddenBadges = earnedBadges - shownBadges;
  const hiddenBadgesLabel = hiddenBadges > 0
    ? t("producer.card.badges.overflow_aria", { count: hiddenBadges })
    : "";
  // MEH-2010: an explicit width, because the c_fill path is deliberately NOT
  // covered by DEFAULT_MAX_WIDTH (cloudinary.js:58-66) — c_fill + w_1200 would
  // UPSCALE every original narrower than 1200px and spend more bandwidth, not
  // less. 828 is derived, not picked: the widest box `sizes` below can claim
  // is 33vw at its own 1200px breakpoint edge (= 396 CSS px), and above that
  // breakpoint `max-w-7xl` (1280) + `px-4` caps the content column at 1248,
  // where the widest grid this card renders into is lg:grid-cols-3
  // (/producers?q=, MEH-819) at (1248 - 48)/3 = 400 CSS px. 400 x DPR 2 = 800, rounded
  // up to 828 — the first entry in Next's default `deviceSizes`, so the
  // optimizer's most likely request is a pass-through rather than an upscale.
  const imgSrc = optimizeCloudinary(producer.images?.[0], {
    aspectRatio: IMAGE_RATIOS.square,
    width: 828,
  });
  // MEH-1211: a present-but-dead image URL renders the browser broken-glyph +
  // overflowing alt. Track load failure and fall back to the canonical no-photo
  // placeholder below (the same else-branch used when imgSrc is absent).
  // MEH-4467: the URL that failed, so a new imgSrc resets it by itself.
  const [failedImgSrc, setFailedImgSrc] = useState(/** @type {string | null} */ (null));
  const imgError = failedImgSrc !== null && failedImgSrc === imgSrc;
  // MEH-3894: a logo that fails to load falls back to the seed, not a broken image.
  // MEH-4088 (21/12): the logo is drawn only on the no-photo tile, so it is
  // probed only there. Probing it on every card downloaded a logo nobody saw
  // (10 on the home page, 16 on /producers, each the 320px R2 copy).
  const showsPhoto = Boolean(imgSrc) && !imgError;
  const large = useIsLargeCard();
  const allPhotos = [...new Set((producer.images ?? []).filter(Boolean))];
  const logoSrc = useImageLoads(!showsPhoto && producer.logo_url ? optimizeCloudinary(producer.logo_url, { width: 112 }) : null);
  // A small blurred copy of the same photo under it while it loads, instead
  // of an empty sand box (LQIP; lib/cloudinary.js previewPhotoUrl: our 320px
  // R2 copy, no Cloudinary traffic). MEH-4088 (21/12): drawn through the image
  // optimizer at 32 CSS px (PREVIEW_SIZES), about 1 KB, not the whole 320px
  // copy (~10 KB) — under blur-md the two look the same, and the full copy on
  // every card put the home page over its Lighthouse byte line. Lazy like the photo, so cards below the
  // fold fetch nothing. Removed once the photo has loaded, so a photo with
  // transparent parts never shows the blur through. Keyed by URL like
  // failedImgSrc: a new photo gets its own preview without an effect.
  const [loadedImgSrc, setLoadedImgSrc] = useState(/** @type {string | null} */ (null));
  const imgPreview =
    imgSrc && !imgError && loadedImgSrc !== imgSrc
      ? previewPhotoUrl(producer.images?.[0], { aspectRatio: IMAGE_RATIOS.square })
      : null;
  // Same as the photo: eager on a first-screen card, else next/image's lazy.
  // DO NOT scale the preview up to hide the blur's soft edge: a transform on
  // it made Chromium report the photo above it as a layout shift (7 of 10
  // phone loads of /producers, 0 of 10 without it, 15/12).
  const previewLoading = imagePriority ? "eager" : undefined;

  const baseHref = producerPath(producer);
  const taggedHref = referrer ? `${baseHref}?from=${referrer}` : baseHref;
  // MEH-4613: the search that showed this card, read back by contact-tracking
  // (searchTermTag) for the owner's «מה חיפשו כשמצאו אתכם».
  // MEH-4088 (21/12): nothing is fetched on sight; when a page is fetched
  // ahead of the tap is lib/use-card-prefetch.js. Since the home hero shrank,
  // the first cards sit in the first screen, and Next's
  // viewport prefetch loaded the business page's own JS (~85 KB gzip) and its
  // RSC for each one on every home load (the same trade as the site chrome,
  // MEH-2850 / MEH-3628, and the home map link, MEH-3748).
  const producerHref = searchTerm
    ? `${taggedHref}${taggedHref.includes("?") ? "&" : "?"}st=${encodeURIComponent(searchTerm.trim().slice(0, 60))}`
    : taggedHref;

  const firstCategory = producer.categories?.[0];
  const category = firstCategory?.name ? categoryLabel(t, firstCategory) : undefined;
  const { glyph: CategoryGlyph, isFallback: noGlyph } = resolveCategoryGlyph(firstCategory);

  const userLoc = useUserLocation();
  // MEH-1301: distance unit follows the active locale through
  // producers.distance_approx (MEH-3158). MEH-1307: no " ממך" tail.
  // MEH-1938 chunk 3: distance to the CLOSEST point, read through
  // producerPoints() instead of Producer.lat/lng directly. Mirrors the
  // backend's haversine_min_km (producer_queries.py:51). Chunk 5a removed the
  // fallback on BOTH sides: a producer with no usable location row now has no
  // point and no distance, rather than one synthesised from the columns.
  const points = producerPoints(producer);
  const distanceKm =
    userLoc && points.length > 0
      ? approxKm(Math.min(...points.map((pt) => haversineKm(userLoc.lat, userLoc.lng, pt.lat, pt.lng))))
      : null;
  const distanceLabel = distanceKm != null ? t("producers.distance_approx", { n: distanceKm }) : null;

  const rawDescription =
    (producer.short_description || producer.top_product_name || "").trim();
  const descriptionText =
    // MEH-4229: the same number the owner's, the admin's and registration's
    // tagline field stop at (limits.py BUSINESS_TAGLINE_MAX).
    rawDescription.length > TAGLINE_MAX
      ? rawDescription.slice(0, TAGLINE_MAX).trimEnd() + "…"
      : rawDescription;

  // MEH-2751: the card no longer draws the availability dot (green = «זמין
  // היום», grey = «עמוס השבוע» / «בהפסקה»). It carried no word, was hidden
  // from screen readers, and visitors could not tell what it meant (Sapir,
  // 6/11). The state stays on the business page. Only the vacation check
  // below still reads it, to hide the order-window line.
  const isOnVacation = deriveAvailability(producer) === "on_vacation";
  // Sapir 23/12: under the name every card says what the business makes (up to
  // two lines), then where it is. A description that only repeats the name,
  // the category or the city gives way to the category, so no fact is said
  // twice. The category joins the place line from sm, where there is room.
  const leadText = addsCardFact(descriptionText, producer, category) ? descriptionText : "";

  // MEH-1880 — derived "open for orders" line.
  //
  // Time-derived, so it reads `now` from useNow (line above): the server
  // render and the hydration use the moment the page was rendered, and the
  // visitor's own clock right after.
  // MEH-2264: today's special_hours override (if any) wins over the weekly day
  // — a card must not say "open" on a date the owner marked closed.
  const orderStatus = getOrderWindowStatus(producer.order_window, now, producer.special_hours);

  // Shown on the photo (CardPhotoStatus), and only when something is open or
  // different (Sapir 28/12). A closed line was kept under the photo since 09/12
  // so that the card would not change its height near the hour; on the photo
  // nothing moves, and the business page says when it opens.
  //
  // Vacation wins over the order hours.
  // `isOnVacation` is the one owner of it on this card.
  // `takes_site_orders` is set per page by GET /producers with the same test
  // as the business page (product_order_menu.attach_takes_site_orders_list),
  // so a closed card of a business that takes site orders says «הזמנה מראש»,
  // as the page does (MEH-3961).
  const orderLineStatus = resolveHeaderStatus({
    isVacation: isOnVacation,
    orderStatus,
    takesSiteOrders: Boolean(producer.takes_site_orders),
    // MEH-4571: «נפתח ב־…» replaces the order-hours line until the opening day.
    openingDate: getOpeningSoonDate(producer, locale, israelToday(now)),
  });
  // REUSES: lib/use-card-prefetch.js. This router
  // is next/navigation's, which adds no locale, so the path carries it the
  // way the i18n Link does (prefix only off the default locale, "as-needed"):
  // /en cards prefetch and open /en pages (MEH-4088 review). Next dedupes a
  // repeated prefetch.
  const localizedHref = locale === routing.defaultLocale ? producerHref : `/${locale}${producerHref}`;
  const { card, intent } = useCardPrefetch(router, localizedHref);

  // The tapped card's photo moves into the business page's photo.
  const flight = usePhotoFlight(producer.id);

  const handleRootClick = (e) => {
    if (e.target.closest("a, button")) return;
    if (onClick) {
      onClick(producer);
    } else {
      router.push(localizedHref);
    }
  };

  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- bare-surface tap only; the name <Link> is the keyboard path to the page
    <article
      onClickCapture={flight.onClickCapture}
      onClick={handleRootClick}
      data-testid="producer-card"
      data-row-card="4"
      {...card}
      className={[
        // Sapir 15/12: a flat white box on the cream page, with no border
        // line and no divider (components/ui/cardSurface.js owns the box).
        // MEH-991 (CARD-22): pressed feedback is opacity .95 only. No scale (15/12):
        // iOS holds :active while a finger scrolls the list, so one card sat 2%
        // smaller than its row neighbour (Sapir's phone shot).
        // `relative`: the card holds its own sr-only lines (`absolute`). Without
        // it «N שמרו» escaped a sideways shelf and widened the whole phone page.
        `${CARD_SURFACE} ${CARD_SURFACE_HOVER} relative min-w-0 flex flex-col grid-cols-1 h-full group`,
        pressedLook(large),
        active ? "ring-2 ring-primary" : "",
        onClick ? "cursor-pointer" : "",
      ].join(" ")}
    >
      <BusinessCardActionSurface className="relative" hasPhoto={Boolean(imgSrc && !imgError)}>
        {/* A second way in for a tap or a click only. A screen reader read the
            business twice on every card and Tab stopped twice (measured 25/12,
            240 cards), so the name's link below is the one they get. */}
        <Link
          prefetch={false}
          {...intent}
          href={producerHref}
          aria-hidden="true"
          tabIndex={-1}
          className="block outline-none"
        >
          {/* min-h in rem: the badge pills on the photo grow with the text,
              the photo of a narrow card did not. At 200% text the pills
              covered the middle of the photo link (flows/71 E, MEH-3080).
              6rem is under the photo height of every phone card at 100%. */}
          {/* Sapir 23/12: a taller photo (was 4:3), the same on every card and
              with no wide card among them; square from sm, where the card is
              wide enough. SkeletonProducerCard draws the same box. */}
          <ViewTransition name={showsPhoto ? flight.name : undefined} share={PHOTO_FLIGHT_CLASS} default="none">
          <BusinessCardPhoto data-testid="producer-card-media" className="relative w-full aspect-[25/27] sm:aspect-square min-h-[6rem] overflow-hidden bg-background">
            {imgPreview && (
              <Image
                src={imgPreview}
                alt=""
                aria-hidden="true"
                fill
                sizes={PREVIEW_SIZES}
                data-blur-preview=""
                className="object-cover blur-md"
                loading={previewLoading}
              />
            )}
            {imgSrc && !imgError ? (
              <Image
                src={imgSrc}
                alt={producer.name}
                fill
                className="object-cover object-center transition-transform duration-300 ease-quart group-hover:scale-[1.02]"
                sizes={`(max-width: 768px) ${large ? 100 : 50}vw, (max-width: 1200px) 33vw, 25vw`}
                // MEH-2233: a card in the first screen of a grid can be the
                // page's LCP element; lazy makes the browser wait for layout
                // before it asks for the file. The grid decides per position
                // (lib/card-image-priority.js). `preload` is NOT used — Next's
                // docs rule it out when several images could be the LCP.
                {...(imagePriority ? { loading: "eager" } : {})}
                {...(imagePriority === "high" ? { fetchPriority: "high" } : {})}
                // MEH-3983: a grid the reader is coming BACK to passes "sync".
                // next/image decodes async by default, so a remounted card
                // painted its empty tile first and the cached photo a frame
                // later: every photo on screen blinked on Back (iOS Safari).
                {...(imageDecoding ? { decoding: imageDecoding } : {})}
                onError={() => setFailedImgSrc(imgSrc)}
                onLoad={() => setLoadedImgSrc(imgSrc)}
              />
            ) : (
              // No photo: what the business sells, as its category's own icon,
              // or its logo when it has one. Not the business's name (25/12,
              // was MEH-2440's name plate): the name stands right below in the
              // card's title, so it was read twice, and a long one was cut
              // here («משק הבקר של…»). An unknown category gets no icon, never
              // a stand-in leaf (MEH-1441, MEH-2440).
              <div className="absolute inset-0 grid place-items-center bg-background-alt [[data-ground=alt]_&]:bg-background" data-testid="card-no-photo">
                {/* MEH-2833 (seed layer, board 7): one seed in the business's own
                    colour (seedColorFor(producer.id), fixed per business),
                    cropped in the START-top corner, opposite the heart
                    (MEH-2844, Sapir 08/11). A caller's own control in that
                    corner (startCornerControl, /favorites' bell) wins, and a
                    logo stands instead of it (MEH-3894, Sapir 26/11). */}
                {!startCornerControl && !logoSrc && (
                  <Seed
                    color={seedColorFor(producer.id).fill}
                    size={70}
                    rotate={-36}
                    highlight
                    className="absolute -top-[60px] sm:-top-[46px] -start-[30px] opacity-35 pointer-events-none rtl:-scale-x-100"
                  />
                )}
                {logoSrc ? (
                  <Avatar
                    src={logoSrc}
                    size={80}
                    fit="contain"
                    tone="none"
                    decorative
                    data-testid="card-logo"
                    className="bg-surface shadow-sm"
                  />
                ) : (
                  !noGlyph && <CategoryGlyph aria-hidden="true" data-testid="card-category-glyph" className="size-14 sm:size-20 text-primary/45" />
                )}
              </div>
            )}
            {large && showsPhoto && <CardPhotoSwipe producerId={producer.id} images={allPhotos} name={producer.name} />}
          </BusinessCardPhoto>
          </ViewTransition>
        </Link>

        <CardHeart producer={producer} />

        <CardPhotoStatus producer={producer} now={now} status={orderLineStatus} orderByLine={orderByLine} underControl={Boolean(startCornerControl)} />

        {/* MEH-3508 (Sapir 20/11): the badges are back ON the photo, bottom-start,
            where they sat before MEH-3321 — under the name they pushed the card
            into extra rows. What MEH-3321 fixed (three pills stacked over a
            third of the photo) does not come back: the photo strip holds ONLY
            the one-line group (max 2 + «+N») and never wraps. */}
        {/* MEH-3321 (15/11) had moved the row to the body; MEH-3508 reverses the
            placement and keeps its other fixes (no empty strip, one line).
            Badge row — bottom-start over the image (Assembly v2), max 2.
            MEH-76 chunk 4 (S12 §04-B): list density — verified renders the
            icon-only seal; declared shows nothing (no placeholder). */}
        {/* MEH-1547: the z-[2] that used to sit here was REMOVED. `z-index` on
            an absolutely-positioned element creates a stacking context, which
            trapped the +N Popover's mobile bottom sheet (the popover-sheet token, 1210) at level 2 —
            BottomNav (the bottom-nav token, 1000, BottomNav.jsx:237) painted over it and the
            disclosed labels were unreadable (caught in self-QA, not by tests).
            The strip is a LATER sibling of the image <Link> in the same
            stacking context, so plain `absolute` already paints it above the
            photo — verified at 375px + 1440px, badges unchanged. z-index ledger:
            .claude/rules/rtl.md (sheet family 1200/1210 > BottomNav 1000). */}
        {/* MEH-1592: the strip is the +N popover's collision boundary — the
            panel is placed so it clears this whole box. */}
        {/* MEH-4300: «+N»'s hit area is its own 24×24 box (WCAG 2.5.8 AA), like
            the badge pills beside it (MEH-4162). DO NOT give it a 44px reach
            back (min-h-touch + -m-2.5, MEH-1508): the invisible 10px ring sat
            on the photo link and took taps meant for the business page. */}
        {/* MEH-2856 (Sapir 09/11): the badges sit on ONE line. The pills and
            «+N» are a no-wrap group (data-badge-line) capped at the strip's
            width: the photo minus its insets (8px each on a phone, 4px under
            360px of screen, where a long badge was cut; 12px and 8px from sm);
            useBadgesThatFit() shows as many of the first 2 badges as fit and
            moves the rest into «+N». Two long pills used to stack (ערוגות נועם
            at 390). An offer, or the recognition tier, is the first pill on
            the same line (Sapir 28/12). */}
        {(hasLead || earnedBadges > 0) && (
        <div
          ref={badgeStripRef}
          // The large card's photo dots stand at the other end of this line.
          className={`absolute flex items-center ${large ? "group-has-[[data-shows-product]]:invisible bottom-3 start-3 max-w-[calc(100%-6.5rem)]" : "bottom-2 start-2 max-w-[calc(100%-1rem)] max-[359px]:start-1 max-[359px]:max-w-[calc(100%-0.5rem)] sm:bottom-3 sm:start-3 sm:max-w-[calc(100%-1.25rem)]"}`}
          data-testid="card-badge-strip"
          // How many pills fit depends on the card's width, and the rest are
          // one «+N» away at every width: the phone↔desktop parity read
          // (69-viewport-parity.spec.ts) skips it, as it does other trims.
          data-parity-trim=""
        >
          <div
            ref={badgeLineRef}
            data-badge-line
            className="flex flex-nowrap items-center gap-x-1 min-w-0 max-w-full"
          >
          {showsOffer && <OfferBadge offer={producer.active_offer} variant="photo" />}
          {showTrust && <TrustBadge tier={producer.trust_tier} compact avoidRef={badgeStripRef} />}
          {shownBadges > 0 && <BadgeRow producer={producer} limit={shownBadges} surface="card" avoidRef={badgeStripRef} nowrap stated={statedBadges} />}
          {hiddenBadges > 0 && (
            // MEH-991 (CARD-09): v4 LOCK — third badge collapses to +N.
            // MEH-1547: the +N counter becomes a Popover trigger listing the
            // HIDDEN badges (labels only) — it was the one dead element in an
            // otherwise tappable badge row. The v4 LOCK stays: still max 2
            // visible badges, this adds disclosure, not visible badges.
            // REUSES: components/BadgeRow.jsx:233 — Popover trigger pattern
            // (MEH-813 transparent hit-area button wrapping the visible pill;
            // Popover injects the toggle + the card-Link tap guard, and
            // handleRootClick above ignores button descendants anyway).
            // sheetOnMobile: an anchored panel cannot fit inside a 166px-wide
            // mobile grid card (article is overflow-hidden), so below lg it
            // presents as the MEH-1334 bottom sheet.
            // w-max (not a fixed w-40): the card's own overflow-hidden clips
            // the panel, and the popover anchors start-0 from the chip — which
            // sits ~141px into a 294px xl:grid-cols-4 card, so a 160px panel
            // lost 7px off its inline-end (measured in self-QA). Content-sized
            // + nowrap keeps the widest label ("בחירת העורכות") inside the card.
            <Popover
              contentTestId="badge-overflow-popover"
              contentClassName="w-max whitespace-nowrap"
              sheetOnMobile
              closeLabel={t("common.aria.close")} // MEH-3271: sheet ✕
              // MEH-1592: lg-and-up presentation moves to the overlay layer.
              // The pre-1592 anchored panel opened `top-full` DOWNWARD out of a
              // strip pinned to the photo's bottom edge, so it landed on the
              // card title / rating row (measured 47.9x24.1px of overlap at
              // 1440px) and on any sibling pill that had wrapped below it.
              // Overlay mode places it above the whole strip instead, portalled
              // out of the card's overflow-hidden. Below lg, sheetOnMobile
              // still wins — the sheet was never the colliding surface.
              overlay
              avoidRef={badgeStripRef}
              trigger={
                <Pressable
                  type="button"
                  aria-label={`+${hiddenBadges} · ${hiddenBadgesLabel}`}
                  data-testid="badge-overflow"
                  dir="ltr"
                  className="group inline-flex shrink-0 items-center justify-center min-h-[24px] min-w-[24px] focus:outline-none"
                >
                  <span className="inline-flex items-center rounded-full bg-surface-card/95 border border-border text-fg-muted px-1.5 py-0.5 text-2xs font-medium group-focus-visible:ring-2 group-focus-visible:ring-primary">
                    +{hiddenBadges}
                  </span>
                </Pressable>
              }
            >
              {/* MEH-1714: the panel opened as a bare label list with no
                  heading, so it read as an orphan pill floating over the
                  photo (Sapir QA 28/07: "למה התג של הכשר נראה ככה"). The
                  labels.md disclosure contract wants the affordance AND the
                  copy that says what is behind it — MEH-1547 shipped the
                  affordance, this is the copy. Muted + one step smaller than
                  the labels so the list stays the primary content; the
                  role="list"/"listitem" tree below is untouched, and the
                  heading sits outside it so it is not announced as an item. */}
              <span className="mb-1.5 block text-xs font-medium text-fg-muted">
                {t("producer.card.badges.overflow_heading")}
              </span>
              {/* The overflow used to read `b.label` straight off BADGE_CONFIG,
                  which is the one badge surface that never passes through
                  BadgeRow — so MEH-1711's kashrut resolver did not reach it and
                  a kosher pill in position 3+ said the fallback while the
                  detail page said "חלק". Same shared resolver as the visible
                  pills now (BadgeRow.jsx `resolveBadgeLabel`), imported rather
                  than reimplemented so the two cannot drift. `allBadges` and
                  `.slice(2)` are untouched: this changes what the rows SAY,
                  not which rows are here, so the max-2 visible cap and the
                  MEH-1714 heading above are unaffected. */}
              {/* MEH-1847: each row gains a muted one-line explanation. The
                  panel's heading promises "עוד על העסק הזה" and then delivered a
                  column of bare words — a badge with no explanation is a jargon
                  leak, and this is the surface where it was worst, since a badge
                  in position 3+ has no chip context around it.
                  Copy is the badge tooltip (messages `badges.<key>.tooltip`, MEH-2740) VERBATIM — the honest
                  any-product wording MEH-1439 already wrote — so this adds zero
                  new strings and inherits that copy review rather than
                  reopening it. Same visual idiom as the FilterSheet subtext
                  rows (MEH-1418/1507): muted, one step down, below the label.
                  REUSES: frontend/components/FilterSheet.jsx:248 (conditional
                  subtext line — `subtext && <p className="text-xs text-fg-muted …">`).
                  The tooltip is read off `b`, the BADGE_CONFIG entry after
                  useBadgeCopy() added its words (MEH-2740).
                  Rendered CONDITIONALLY: a key with no tooltip renders the label
                  alone rather than an empty line. Every key has one today, so
                  that branch is defensive — it exists so adding a tooltip-less
                  badge later cannot open a gap in the panel.
                  gap-1 → gap-2: with two-line rows the old spacing put the next
                  row's label as close to the previous row's description as to
                  its own, which breaks the grouping. Row CONTENT is what changed
                  here — `allBadges` and `.slice(2)` are untouched, so the max-2
                  visible cap, the MEH-1714 heading and the MEH-1593 overlay
                  behaviour are all unaffected. */}
              <span className="flex flex-col gap-2" role="list">
                {cardBadges(producer, now, statedBadges)
                  .slice(shownBadges)
                  .map((b) => withBadgeCopy(b, { producer, now }))
                  .map((b) => {
                    const icon = badgeIcon(b.key);
                    return (
                    <span key={b.key} role="listitem" className="block">
                      {/* MEH-2584: same leading glyph as the visible pills. */}
                      <span className="flex items-center gap-1">
                        {icon && <span aria-hidden="true" className="inline-flex">{icon}</span>}
                        {resolveBadgeLabel(b, producer, tKashrut)}
                      </span>
                      {b.tooltip && (
                        <span className="block text-xs leading-snug text-fg-muted">
                          {b.tooltip}
                        </span>
                      )}
                    </span>
                    );
                  })}
              </span>
            </Popover>
          )}
          </div>
        </div>
        )}
      </BusinessCardActionSurface>

      {/* Sapir 28/12: six text lines on every card, so all cards on a page are one
          size: three for the name and the description, one for the place, one for
          how you receive, one for ordering. A line with nothing to say stays
          blank (docs/DESIGN.md «Business cards are one size»). No price here
          (MEH-1210). */}
      <div className="min-w-0 px-2.5 py-3 sm:p-4 flex flex-col grid-cols-1 flex-1 gap-1.5" data-testid="card-body" data-row-card-body="">
        <CardWords producer={producer} href={producerHref} linkProps={intent} leadText={leadText} distanceLabel={distanceLabel} highlightQuery={highlightQuery} statedCategory={statedCategory} />
        <div className="border-t border-border pt-1.5 empty:border-transparent [container-type:inline-size]" data-testid="card-logistics" data-card-details="">
          <CardFulfillmentLine producer={producer} t={t} tMap={tMap} fee={cardFee} freeAbove={freeAbove} />
        </div>
      </div>
    </article>
  );
}
