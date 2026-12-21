// @ts-check
"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
// MEH-3076: the category name follows the locale (category_names.<slug>).
import { categoryLabel } from "@/lib/category-label";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import Image from "next/image";
import { Clock, HeartStraight } from "@phosphor-icons/react";
import BadgeRow, { resolveBadgeLabel } from "./BadgeRow";
import CardFulfillmentLine from "./CardFulfillmentLine";
import CardBulkOffer from "./CardBulkOffer"; // MEH-4698
import TrustBadge from "./TrustBadge";
import OfferBadge, { freeDeliveryThreshold } from "./OfferBadge";
import { optimizeCloudinary, previewPhotoUrl, IMAGE_RATIOS } from "@/lib/cloudinary";
import { highlightMatch } from "@/lib/highlight-match";
import { getOrderWindowStatus } from "@/lib/order-window-status";
import { resolveDeliveryFee } from "@/lib/delivery-fee";
// MEH-1880: imported from the producer PAGE's lib on purpose. The card shows
// the same status, in the same words, as the page header — a second copy here
// would be two owners for one status, and they would drift on the first change.
// Nothing is mutated there; this is a read-only reuse of pure helpers.
import { humanTime } from "@/lib/time-format";
import { israelDayKey, israelTime, orderStatusLabel, resolveHeaderStatus } from "@/app/[locale]/producer/[id]/lib/order-status";
// 10/12: the vacation line uses the header's return-date format (same reuse).
import { getOpeningSoonDate, getVacationReturnDate } from "@/app/[locale]/producer/[id]/lib/producer-format"; // + MEH-4571
import { israelToday } from "@/lib/israel-date";
import { useUserLocation } from "@/lib/user-location";
import { haversineKm, approxKm } from "@/lib/distance";
import { producerPoints } from "@/lib/producer-points";
import { cardBadges, badgeCount } from "@/lib/badges";
import { playSaveBloom } from "@/lib/save-bloom";
import { useBadgeCopy } from "@/lib/use-badge-copy";
import { badgeIcon } from "@/lib/chip-icons";
import { deriveAvailability } from "@/lib/availability";
import Popover from "@/components/ui/Popover";
import Avatar from "@/components/ui/Avatar";
import { useAuth } from "@/lib/auth-context";
import { showToast } from "@/lib/toast";
import { enqueueFavoriteOnLogin } from "@/lib/post-login-action";
import {
  setFavoritedLocal,
} from "@/lib/favorites-cache";
import { watchFavorited } from "@/lib/watch-favorited";
import api from "@/lib/api";
import Seed from "@/components/brand/Seed";
import { seedColorFor } from "@/lib/brand-seeds";
import RatingCompact from "@/components/ui/RatingCompact";
import { cardReviewCountOnly, hasCardRating } from "@/lib/rating-gate";
import { producerPath } from "@/lib/producer-path";
import useIsraelToday, { useNow } from "@/lib/use-israel-today";
import { openExtraService } from "@/lib/extra-hours";
import useImageLoads from "@/lib/use-image-loads";
import { TAGLINE_MAX } from "@/lib/business-text-limits";
import Pressable from "@/components/ui/Pressable";

/**
 * Card-level heart. Distinct from <FavoriteButton> (producer detail):
 *   - No fetch on mount (reads from favorites-cache hydrated once).
 *   - Logged-out guests get optimistic local fill + snackbar-with-link.
 *   - Hidden when the viewer owns this producer.
 * MEH-643: green ink (NEVER red, MEH-636) — outline default, green fill saved.
 */
function CardHeart({ producer, onCountChange }) {
  const t = useTranslations();
  const { user } = useAuth();
  const [favorited, setFavorited] = useState(false);
  const [guestSaved, setGuestSaved] = useState(false);

  // MEH-730 (restored from pre-v4): clear the guest-saved flag the moment a
  // user logs in — otherwise a heart saved as guest stays visually stuck
  // "on" even when the account's real favorites say otherwise, and after a
  // logout in place a guest tap works again. MEH-4467: cleared during render
  // (guarded), not in the effect below.
  if (user && guestSaved) setGuestSaved(false);

  useEffect(() => {
    if (!user) return;
    return watchFavorited(producer.id, setFavorited);
  }, [user, producer.id]);

  if (user && user.producer_id === producer.id) return null;

  const filled = favorited || guestSaved;

  const toggle = async (e) => {
    e.stopPropagation();
    e.preventDefault();

    if (!user) {
      if (guestSaved) return; // one-shot for guests per session
      setGuestSaved(true);
      playSaveBloom(e.currentTarget);
      enqueueFavoriteOnLogin(producer.id);
      const nextPath =
        typeof window !== "undefined"
          ? window.location.pathname + window.location.search
          : "/";
      showToast.info(t("producer.card.favorites.saved_login_prompt"), {
        duration: 5000,
        action: {
          label: t("producer.card.favorites.login_cta"),
          href: `/login?redirect=${encodeURIComponent(nextPath)}`,
        },
      });
      return;
    }

    const next = !favorited;
    // Seeds open from the heart on a save only; an unsave stays quiet.
    if (next) playSaveBloom(e.currentTarget);
    setFavorited(next);
    setFavoritedLocal(producer.id, next);
    onCountChange?.(next ? 1 : -1);
    try {
      if (next) {
        await api.post(`/users/me/favorites/${producer.id}`);
        // MEH-2526: after the server accepts, point at where updates live.
        showToast.success(t("producer.card.favorites.saved_toast"), {
          icon: <HeartStraight size={18} weight="fill" />,
          duration: 5000,
        });
      } else {
        await api.delete(`/users/me/favorites/${producer.id}`);
      }
    } catch (err) {
      // MEH-730 (restored from pre-v4): 404 on DELETE means the favorite was
      // already gone server-side — keep the heart un-filled and only revert
      // the optimistic count decrement; a full state revert would re-fill
      // the heart for a favorite that doesn't exist.
      if (!next && err?.response?.status === 404) {
        onCountChange?.(1);
        return;
      }
      setFavorited(!next);
      setFavoritedLocal(producer.id, !next);
      onCountChange?.(next ? -1 : 1);
      showToast.error(t("error.generic"));
    }
  };

  // MEH-643/MEH-472: single gerund aria "שמירה" (matches the "טעינה" pattern).
  // MEH-991 (CARD-05): cream circle per Populated frame.
  // MEH-1028 (CARD-27): mobile density variant — 34px box + 8px inset on <640px;
  // desktop keeps the 44px touch-target box + 12px inset (sm: up). The mobile 34px
  // circle stays (v4 design lock); MEH-3195 gives it a 44px hit area (below).
  return (
    <Pressable
      type="button"
      onClick={toggle}
      aria-label={t("producer.card.favorites.aria")}
      aria-pressed={filled}
      title={t("producer.card.favorites.aria")}
      data-testid="card-heart"
      className="absolute top-2 end-2 sm:top-3 sm:end-3 z-10 w-[34px] h-[34px] sm:w-11 sm:h-11 bg-background/90 hover:bg-background border border-border shadow-sm rounded-full flex items-center justify-center transition-colors duration-base ease-quart focus-ring before:absolute before:-inset-[6px] before:content-['']"
      // MEH-3195: the 34px circle (1px border, 32px padding box) gets a 44px
      // tap area: the ::before is placed from the padding box, so 32 + 2×6.
    >
      {/* Green ink, never red (MEH-636): outline default, green fill when saved. */}
      <HeartStraight
        size={24}
        weight={filled ? "fill" : "regular"}
        className="text-primary"
        aria-hidden="true"
      />
    </Pressable>
  );
}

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
 * still too wide breaks inside itself (MEH-2849) instead. When the card's
 * width changes (rotation, grid change, text zoom reflow) the count resets to
 * the cap and settles again.
 */
function useBadgesThatFit(lineRef, earned) {
  const cap = Math.min(BADGE_STRIP_MAX, earned);
  const [fit, setFit] = useState({ cap, shown: cap });
  // A different badge set (new producer prop) starts over from the cap —
  // reset during render, so the layout effect below measures the new set
  // before paint instead of a stale count flashing first.
  if (fit.cap !== cap) setFit({ cap, shown: cap });
  const { shown } = fit;
  useIsomorphicLayoutEffect(() => {
    const el = lineRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    if (shown > 1 && el.scrollWidth > el.clientWidth + 1) {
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

/** @param {{ producer: import("@/types/entities").ProducerSummary, active?: boolean, onClick?: (producer: import("@/types/entities").ProducerSummary) => void, referrer?: string, highlightQuery?: string, searchTerm?: string, startCornerControl?: import("react").ReactNode, imagePriority?: "high" | "eager", imageDecoding?: "sync" }} props */
export default function ProducerCard({ producer, active, onClick, referrer, highlightQuery = null, searchTerm = null, startCornerControl = false, imagePriority = undefined, imageDecoding = undefined }) {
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
  const freeAbove = freeDeliveryThreshold(producer.active_offer, today);
  // Same namespace BadgeRow.jsx and KashrutBadgeStrip.jsx:115 use, so the
  // overflow rows read the identical `kashrut.badges.*.label` strings the
  // visible pills and the detail page read.
  const tKashrut = useTranslations("kashrut");
  const withBadgeCopy = useBadgeCopy();
  const router = useRouter();
  // The card's own heart moves the count at once; any new count from the
  // server replaces it. MEH-4467: re-seeded during render when the server
  // count changes (guarded), instead of an effect copying the prop back in.
  const serverFavCount = producer.favorites_count ?? 0;
  const [localFavCount, setLocalFavCount] = useState(serverFavCount);
  const [favSeed, setFavSeed] = useState(serverFavCount);
  if (favSeed !== serverFavCount) {
    setFavSeed(serverFavCount);
    setLocalFavCount(serverFavCount);
  }
  /** @param {number} delta */
  const bumpFavCount = (delta) => setLocalFavCount((count) => Math.max(0, count + delta));
  // MEH-1592: collision boundary handed to the +N Popover and the badge
  // tooltips. Since MEH-3508 the badge strip's own popovers use
  // badgeStripRef below; this one serves the body's TrustBadge.
  const cardBodyRef = useRef(null);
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
  const earnedBadges = badgeCount(producer, now);
  const shownBadges = useBadgesThatFit(badgeLineRef, earnedBadges);
  const hiddenBadges = earnedBadges - shownBadges;
  const hiddenBadgesLabel = hiddenBadges > 0
    ? t("producer.card.badges.overflow_aria", { count: hiddenBadges })
    : "";
  // MEH-3321/3508: neither strip renders empty — the body's pill row would
  // still cost a gap in its flex column.
  const showTrust = (producer.trust_tier ?? 1) >= 4;
  const hasMetaPills = showTrust;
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
    aspectRatio: IMAGE_RATIOS.card,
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
      ? previewPhotoUrl(producer.images?.[0], { aspectRatio: IMAGE_RATIOS.card })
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
  // MEH-4088 (21/12): prefetch on touch, hover or focus, not on sight. Since
  // the home hero shrank, the first cards sit in the first screen, and Next's
  // viewport prefetch loaded the business page's own JS (~85 KB gzip) and its
  // RSC for each one on every home load (the same trade as the site chrome,
  // MEH-2850 / MEH-3628, and the home map link, MEH-3748).
  const producerHref = searchTerm
    ? `${taggedHref}${taggedHref.includes("?") ? "&" : "?"}st=${encodeURIComponent(searchTerm.trim().slice(0, 60))}`
    : taggedHref;

  const firstCategory = producer.categories?.[0];
  const category = firstCategory?.name ? categoryLabel(t, firstCategory) : undefined;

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

  // MEH-3071: the ≥3-reviews card rule lives in lib/rating-gate.js.
  const hasRating = hasCardRating(producer);
  // MEH-3080: 1–2 reviews → the count alone, in the rating's slot.
  const reviewCountOnly = cardReviewCountOnly(producer);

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
  // MEH-2440: the line under the name holds the category, plus the distance
  // only when there is no city line to carry it. With neither, it is skipped
  // instead of rendering an empty row (claude[bot] review on #3694).
  const hasLocationText = Boolean(category || (!producer.city && distanceLabel));

  // MEH-1880 — derived "open for orders" line.
  //
  // Time-derived, so it reads `now` from useNow (line above): the server
  // render and the hydration use the moment the page was rendered, and the
  // visitor's own clock right after. MEH-4452 follow-up: it used to wait for
  // mount, so an open card gained this line after the paint and pushed what
  // was below it (spec 68: the business page footer moved 24px at 09:00).
  // MEH-2264: today's special_hours override (if any) wins over the weekly day
  // — a card must not say "open" on a date the owner marked closed.
  const orderStatus = getOrderWindowStatus(producer.order_window, now, producer.special_hours);

  // 09/12, Sapir's decision card: a card with order hours always shows a
  // line, open or closed, in the words the business page header uses
  // (resolveHeaderStatus + orderStatusLabel, one owner). Why always: the
  // status is decided from the render moment, which the layout caches for up
  // to an hour; near a boundary the visitor's clock can flip it right after
  // hydration. With a line in both states only the text changes, so the card
  // never grows or shrinks (Wolt and Google Maps also keep a closed line:
  // «סגור · נפתח ב…»). No window → no line (MEH-4052).
  //
  // Vacation wins: no order line, the vacation line below instead.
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
  // `nextChange` is checked on the open branch, not assumed (MEH-1546 found
  // a null one on the closed branch rendering the epoch).
  const orderLineOpen = orderLineStatus?.branch === "orders_open";
  const orderLineLabel =
    orderLineStatus?.branch === "vacation" || (orderLineOpen && orderLineStatus.nextChange == null)
      ? null
      : orderStatusLabel(orderLineStatus, t, { compact: true });

  // 10/12 card-states review: a business on vacation stays in the list, and
  // until now its card said nothing about it (the order line is suppressed
  // and the old pill left with MEH-2759). The header's words and tone:
  // «בחופשה · חוזרים ב־{date}» or «בחופשה», gold-deep.
  const vacationDate = orderLineStatus?.branch === "vacation" ? getVacationReturnDate(producer, locale) : null;
  const vacationLabel =
    orderLineStatus?.branch !== "vacation"
      ? null
      : vacationDate
        ? t("producer.detail.header.status.vacation", { date: vacationDate })
        : t("producer.detail.header.status.vacation_no_date");
  // MEH-4563: the business is closed but a service of its «שעות נוספות» is
  // open (a 24/7 fridge) → «המקרר פתוח עכשיו», then after a dot when ORDERS
  // open again («ההזמנות נפתחות …»): nextChange is the order window's, so the
  // line says orders, not «העסק». The whole closed line was three clauses,
  // four lines at 390. A pre-order business keeps its «הזמנה מראש» line, so
  // the card still says site orders are possible. Vacation already wins
  // inside openExtraService. Same render moment as the order line.
  const extraOpen = orderLineOpen ? null : openExtraService(producer, now);
  const reopenDay =
    extraOpen && orderLineStatus?.branch === "orders_closed" && orderLineStatus.nextChange
      ? israelDayKey(orderLineStatus.nextChange)
      : null;
  const extraSecond = reopenDay
    ? t("producer.detail.header.status.orders_closed_short", {
        day: t(`opening_hours.weekdays.${reopenDay}`),
        time: humanTime(israelTime(orderLineStatus.nextChange)),
      })
    : orderLineStatus?.branch?.startsWith("preorder")
      ? orderLineLabel
      : null;
  const statusText = extraOpen
    ? [t(`producer.extra_hours.open_now_card.${extraOpen.kind}`), extraSecond].filter(Boolean).join(" · ")
    : orderLineLabel;
  const statusTone = extraOpen ? "text-primary" : orderLineStatus?.tone;

  // REUSES: lib/use-intent-prefetch.js — the same three events. This router
  // is next/navigation's, which adds no locale, so the path carries it the
  // way the i18n Link does (prefix only off the default locale, "as-needed"):
  // /en cards prefetch and open /en pages (MEH-4088 review). Next dedupes a
  // repeated prefetch.
  const localizedHref = locale === routing.defaultLocale ? producerHref : `/${locale}${producerHref}`;
  const prefetchPage = () => router.prefetch(localizedHref);
  const intent = { onPointerEnter: prefetchPage, onTouchStart: prefetchPage, onFocus: prefetchPage };

  const handleRootClick = (e) => {
    if (e.target.closest("a, button")) return;
    if (onClick) {
      onClick(producer);
    } else {
      router.push(localizedHref);
    }
  };

  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- bare-surface tap only; the image and name <Link>s are the keyboard path to the page
    <article
      onClick={handleRootClick}
      data-testid="producer-card"
      className={[
        // MEH-643 (Assembly v2): flat surface-card, 1px border, sharp corners,
        // NO shadow-lift on hover — hover = border color shift only.
        // MEH-991 (CARD-22): pressed feedback per v4 spec — opacity .95 + scale .98.
        "bg-surface-card overflow-hidden border flex flex-col h-full rounded-none group transition-colors duration-base ease-quart active:opacity-95 active:scale-[0.98]",
        active ? "border-primary ring-2 ring-primary" : "border-border hover:border-primary",
        onClick ? "cursor-pointer" : "",
      ].join(" ")}
    >
      <div className="relative">
        {/* MEH-991 (CARD-23): inset ring — the card's overflow-hidden clips the
            outward .focus-ring box-shadow on this edge-flush link (ImageGallery.jsx:100 idiom). */}
        <Link
          prefetch={false}
          {...intent}
          href={producerHref}
          className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
        >
          <div className="relative w-full aspect-square lg:aspect-[4/3] overflow-hidden bg-background">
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
                sizes="(max-width: 768px) 50vw, (max-width: 1200px) 33vw, 25vw"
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
              // MEH-2440 (Sapir, 27/10): canonical no-photo state is a typographic
              // name plate — the business's own name set large on the warm
              // background-alt, like a label — replacing the MEH-643 leaf glyph +
              // brand wordmark on green-50 (the same tile on 17/29 cards read as
              // a template). Bottom-aligned. (pb clears the one-line badge
              // row on the photo — back there since MEH-3508; pinned by
              // ScanSmallFixes.test.jsx.) keep-all: no mid-word
              // Hebrew break at 22px; overflow-wrap:anywhere is the fallback for
              // a single token wider than the tile, which keep-all can't break.
              <div
                // MEH-2837: pt clears the heart (34px at top-2 → 42px; 44px
                // at sm:top-3 → 56px), so a 3-line name never reaches it.
                // MEH-3894: with the logo in the corner (56px at top-3) the
                // name clears it — pt-20 (80px) / sm:pt-20.
                className={`absolute inset-0 flex flex-col justify-end bg-background-alt p-4 pb-12 sm:p-5 sm:pb-14 ${logoSrc && !startCornerControl ? "pt-20 sm:pt-20" : "pt-12 sm:pt-16"}`}
                role="img"
                aria-label={t("producer.card.aria.image_missing", { name: producer.name })}
              >
                {/* MEH-2833 (seed layer, board 7): one seed in the business's own
                    colour (seedColorFor(producer.id) — fixed per business),
                    ≈70×105, rotated −36°, cropped in a top corner by the image
                    box. MEH-2844 (Sapir 08/11): it sits in the START-top corner,
                    opposite the heart (CardHeart, top-2 end-2), so it never
                    sits under it; same size. Mirrored in RTL here (the end-
                    corner placement mirrored in LTR) so the round end always
                    sits in the corner. Below sm it is cropped 14px higher
                    (−60px): the start corner is where every line of a
                    3-line name begins, and at −46px the first line touched it
                    (measured 0px at 375/390; 13px at −60px).
                    MEH-2844 (Sapir 08/11): the controls win — when the caller
                    also has a control in the start corner (startCornerControl,
                    /favorites' bell), both corners are taken and no seed is
                    drawn. */}
                {/* MEH-3894 (Sapir 26/11): a business with no photo but a logo
                    shows the logo in that corner instead of the seed — its own
                    mark, never a stock image. Same corner rule as the seed. */}
                {!startCornerControl && logoSrc && (
                  <Avatar
                    src={logoSrc}
                    size={56}
                    fit="contain"
                    tone="none"
                    decorative
                    data-testid="card-logo"
                    className="absolute top-3 start-3 bg-surface shadow-sm"
                  />
                )}
                {!startCornerControl && !logoSrc && (
                  <Seed
                    color={seedColorFor(producer.id).fill}
                    size={70}
                    rotate={-36}
                    highlight
                    className="absolute -top-[60px] sm:-top-[46px] -start-[30px] pointer-events-none rtl:-scale-x-100"
                  />
                )}
                <span
                  className="relative font-headline-lg font-bold text-2xl sm:text-3xl leading-[1.05] text-text line-clamp-3 [word-break:keep-all] [overflow-wrap:anywhere]"
                  data-testid="card-name-plate"
                  aria-hidden="true"
                >
                  {producer.name}
                </span>
              </div>
            )}
          </div>
        </Link>

        <CardHeart producer={producer} onCountChange={bumpFavCount} />

        {/* MEH-3508 (Sapir 20/11): the badges are back ON the photo, bottom-start,
            where they sat before MEH-3321 — under the name they pushed the card
            into extra rows. What MEH-3321 fixed (three pills stacked over a
            third of the photo) does not come back: the photo strip holds ONLY
            the one-line badge group (max 2 + «+N»), never wraps, and TrustBadge
            and «משלוחים בלבד» stay in the card body (card-meta-pills). */}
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
            width: the photo minus the 12px start inset and an 8px end inset
            (the pre-2856 strip had none, and a 12px one dropped pills that
            fit on staging);
            useBadgesThatFit() shows as many of the first 2 badges as fit and
            moves the rest into «+N». Two long pills used to stack (ערוגות נועם
            at 390). TrustBadge and the delivery-only pill are not in this
            strip (MEH-3508): they sit in card-meta-pills in the body. */}
        {earnedBadges > 0 && (
        <div
          ref={badgeStripRef}
          className="absolute bottom-3 start-3 flex items-center max-w-[calc(100%-1.25rem)]"
          data-testid="card-badge-strip"
        >
          <div
            ref={badgeLineRef}
            data-badge-line
            className="flex flex-nowrap items-center gap-x-1 min-w-0 max-w-full"
          >
          <BadgeRow producer={producer} limit={shownBadges} surface="card" avoidRef={badgeStripRef} nowrap />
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
              <span className="mb-1.5 block text-2xs font-medium text-fg-muted">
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
                {cardBadges(producer, now)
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
      </div>

      {/* 10/12 (Sapir: «כרטיס בכל המצבים... ממש מבולגן»): two groups, not
          nine equal rows. WHO (place, name, rating, category, description)
          sits tight at the top; HOW (fulfillment, order line, offer, saves)
          sits tight at the bottom (mt-auto). In a grid row a sparse card next
          to a full one used to end in 100-190px of blank white under three
          lines (measured 390/1280); now both cards' logistics share one
          bottom edge and the space falls between the groups. */}
      <div ref={cardBodyRef} className="p-4 flex flex-col flex-1 gap-3" data-testid="card-body">
        <div className="flex flex-col gap-1" data-testid="card-identity">
        {/* Eyebrow = PLACE (MEH-2440, Sapir 27/10): the city leads, in gold,
            with the distance beside it — a directory of where food comes from
            names the place first. The category moved to the line under the
            name. MEH-1073 T10 / MEH-867: no uppercase, no letter-spacing. */}
        {producer.city && (
          <p className="text-xs font-semibold text-accent truncate flex items-center gap-1.5 min-w-0" data-testid="card-place">
            <span className="truncate">
              {producer.city}
              {distanceLabel && (
                <>
                  {" · "}
                  <span data-testid="distance-pill">{distanceLabel}</span>
                </>
              )}
            </span>
          </p>
        )}

        {/* MEH-2837: below sm the rating sits UNDER the name (stacked) — side
            by side in a 2-column grid at 390 it cut names early («חוות ערוגו…»).
            sm and up unchanged. */}
        <div className="grid grid-cols-1 gap-y-0.5 sm:grid-cols-[1fr_auto] sm:gap-3 items-baseline">
          <Link prefetch={false} {...intent} href={producerHref} className="block min-w-0 focus-ring">
            {/* MEH-1028 (CARD-27): mobile density — 16px name on <640px, 20px sm: up. */}
            <h3 className="font-headline-md font-bold text-base sm:text-xl text-text group-hover:text-primary transition-colors duration-base ease-quart leading-snug line-clamp-2">
              {highlightQuery
                ? highlightMatch(producer.name, highlightQuery)
                : producer.name}
            </h3>
          </Link>
          {hasRating && (
            // MEH-1243 (🔒 §7) Google format ★ X.X (N) — the shared RatingCompact (MEH-3071).
            <RatingCompact
              avg={producer.avg_rating}
              count={producer.reviews_count}
              className="shrink-0 justify-self-start sm:justify-self-auto"
              data-testid="card-rating"
            />
          )}
          {/* MEH-3080 (home research 11/12): one or two reviews → how many,
              in the rating's own slot and text size, so a card with it, a card
              with stars and a card with neither stay one height. No star and
              no average: the count is a fact, an average of two is not
              (MEH-1243). Copy is the business page header's count. */}
          {reviewCountOnly > 0 && (
            <span
              className="shrink-0 justify-self-start sm:justify-self-auto whitespace-nowrap text-sm text-fg-muted"
              data-testid="card-review-count"
            >
              {t("producer.detail.header.review_count", { count: reviewCountOnly })}
            </span>
          )}
          {/* 11/12 (Sapir): no rating → the same row, invisible, below sm
              only (stacked under the name there; from sm it sits beside the
              name and takes no height). The category line then sits at one
              height across a phone grid row, as on the map card (MEH-1243),
              and a Google rating can fill the slot later without a shift. An empty
              line of the rating's text size: no star, no «0.0», even hidden. */}
          {!hasRating && reviewCountOnly === 0 && (
            <span
              aria-hidden="true"
              className="invisible sm:hidden text-sm"
              data-testid="card-rating-slot"
            >
              {"\u00A0"}
            </span>
          )}
        </div>

        {hasLocationText && (
        <p
          className="text-sm text-fg-muted truncate flex items-center gap-1.5"
          data-testid="location-line"
        >
          <span className="truncate">
            {category}
            {/* No city → no place line above, so the distance stays here. */}
            {!producer.city && distanceLabel && (
              <>
                {category ? " · " : null}
                <span data-testid="distance-pill">{distanceLabel}</span>
              </>
            )}
          </span>
        </p>
        )}

        {/* MEH-3508: the recognition tier (a business fact, not a BADGE_CONFIG
            badge) stays in the body under the category line, so the photo
            strip is always one line. «משלוחים בלבד» moved into the delivery
            fact line below. Rendered only with content. */}
        {hasMetaPills && (
        <div
          className="mt-0.5 flex flex-wrap items-center gap-x-1 gap-y-2.5 max-w-full"
          data-testid="card-meta-pills"
        >
          {/* MEH-1120 (MEH-1074 Task B): gate raised 3 → 4. Verification tiers
              (2 phone / 3 business) are owned by the BadgeRow seal above
              (verification_tier / ADR-022) — TrustBadge now only carries the
              recognition tiers (4 community-leader, 5 ambassador), so it no
              longer duplicates the "מאומת" seal on the card. */}
          {showTrust && (
            <TrustBadge tier={producer.trust_tier} compact avoidRef={cardBodyRef} />
          )}
        </div>
        )}

        {descriptionText && (
          // MEH-1028 (CARD-27): description hidden on mobile (<640px), visible
          // sm: up — part of the mobile density variant. MEH-2487: at most two
          // lines. The sm: display must be -webkit-box, never `block`: line-clamp
          // only works on -webkit-box, and `sm:block` silently switched it off.
          <p
            className="hidden sm:[display:-webkit-box] text-sm text-text/85 line-clamp-2"
            data-testid="card-description"
          >
            {descriptionText}
          </p>
        )}
        </div>

        <div className="mt-auto flex flex-col gap-2" data-testid="card-logistics">
        {/* MEH-4222 (Sapir 03/12): one «איך מקבלים» line with the map
            card's facts (the fee kept on the delivery word, MEH-1678/2602/
            2744), and «הזמנה במהמקור» in green when she can order here.
            Replaces MEH-3508's truck row and «משלוחים בלבד». */}
        <CardFulfillmentLine
          producer={producer}
          t={t}
          tMap={tMap}
          fee={cardFee}
          freeAbove={freeAbove}
          showExternalOrderChannel={referrer === "home"}
        />

        {vacationLabel && (
          <p
            className={`flex items-start gap-1 text-xs ${orderLineStatus.tone}`}
            data-testid="card-vacation"
          >
            <Clock size={14} className="shrink-0 mt-[1px]" aria-hidden="true" />
            <span className="min-w-0">{vacationLabel}</span>
          </p>
        )}

        {/* MEH-1880 + 09/12: one line whenever the business declares order
            hours, open or closed; no window, or vacation → no node. Decided
            from the render moment (useNow), so it is in the server HTML and
            never arrives after the paint. Copy and tone come from the
            business page's status mapper — zero new keys in either locale. */}
        {statusText && (
          // Tone from the mapper: `text-primary` open, `text-muted` closed —
          // the colours the page header uses. No new colour token.
          //
          // NOT `truncate`, and that is a measured decision. At 375px the card
          // body is 132px wide and the open string needs 138. In RTL the
          // ellipsis lands at the visual left, which is exactly where the
          // time sits, so truncating drops the ONE datum the line carries.
          // Wrapping keeps the time.
          // MEH-3508: a fact line like delivery — 12px, 14px icon, same gap.
          <p
            className={`flex items-start gap-1 text-xs ${statusTone}`}
            data-testid={orderLineStatus?.branch === "opening_soon" ? "card-opening-soon" : extraOpen ? "card-extra-open" : orderLineOpen ? "card-order-window" : "card-order-window-closed"}
          >
            <Clock size={14} className="shrink-0 mt-[1px]" aria-hidden="true" />
            <span className="min-w-0">{statusText}</span>
          </p>
        )}


        {/* MEH-3508: order — what (category, description), then logistics
            (delivery, order window), then extras (offer, favourites). */}
        {/* MEH-2759: the Friday «מגיעה היום» pill (fridayMode + available_today)
            is gone with the state; the Friday strip now lists businesses that
            deliver on Friday. */}

        {/* MEH-1823: the active offer, as a short chip. OfferBadge returns null
            when active_offer is absent, so a business without an offer renders
            byte-identically to before — no wrapper, no gap, no flow change. */}
        {/* MEH-2676: a thresholded free-delivery offer renders in the
            delivery row below instead — one delivery item, amount visible. */}
        {!freeAbove && <OfferBadge offer={producer.active_offer} variant="chip" />}
        {/* /MEH-1823 */}

        {/* MEH-4698 (Topaz 16/12): the quantity price for a big buyer, from a
            group buy that still takes joins. Nothing without one. The one
            price on a discovery card: an approved exception to MEH-1210. */}
        <CardBulkOffer offer={producer.bulk_offer} t={t} />

        {localFavCount >= 5 && (
          <p className="flex items-center gap-1 text-xs text-fg-muted">
            {/* MEH-643/MEH-636: count heart recedes to fg-muted — never red. */}
            <HeartStraight size={14} weight="fill" className="text-fg-muted" aria-hidden="true" />
            {t("producer.card.favorites_count_short", { count: localFavCount })}
          </p>
        )}
        </div>

        {/* MEH-1210: price removed from discovery cards ("מגזין, לא marketplace")
            — exact prices are a marketplace signal; they stay at product level
            inside /producer. One exception (MEH-4698): the quantity price
            line for a business buyer (CardBulkOffer). The prior MEH-1142 price-only footer (mt-auto span)
            is gone; p-4 supplies the card's bottom padding. */}
      </div>
    </article>
  );
}
