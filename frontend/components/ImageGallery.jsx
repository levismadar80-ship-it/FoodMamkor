// @ts-check
"use client";

import SeedMark from "@/components/brand/SeedMark";
import dynamic from "next/dynamic";
import { optionalChunk } from "@/lib/optional-chunk"; // MEH-3946
import { useState, useRef, useCallback, useEffect, useLayoutEffect, ViewTransition } from "react";
import { useTranslations } from "next-intl";
import { CaretLeft, Images, SealCheck } from "@phosphor-icons/react";
import { Link as LocaleLink } from "@/i18n/navigation";
import ImageWithFallback from "./ImageWithFallback";
import BusinessLogo from "./BusinessLogo";
import FavoriteButton from "./FavoriteButton";
import { usePreviewMode } from "@/lib/preview-mode"; // MEH-2916
import ShareButton from "./ShareButton";
import VideoChip from "./VideoChip"; // MEH-339
// MEH-4467: opens only after a tap, so its code loads then.
// REUSES: frontend/app/[locale]/producer/[id]/ProducerDetail.jsx:44 (OrderSheet)
const Lightbox = dynamic(optionalChunk(() => import("./Lightbox"), "Lightbox"), { ssr: false });
import Popover from "./ui/Popover";
// MEH-1843: one owner for the verified-popover body so the masthead seal and
// BadgeRow's hero chip cannot drift apart on the same page.
import { getVerifiedPopoverBody } from "./BadgeRow";
import { previewPhotoUrl } from "@/lib/cloudinary";
import PageTitle from "@/components/ui/PageTitle";
import Pressable from "@/components/ui/Pressable";
import { PHOTO_FLIGHT_CLASS, photoFlightName, photoLanding } from "@/lib/use-photo-flight";
import { trackItemClick } from "@/lib/item-clicks"; // MEH-4623

/**
 * The phone carousel's mounted slides: the current one FIRST (so the first
 * <img> in the carousel is always the visible, priority one — what a reader,
 * a crawler or `locator("img").first()` takes as the hero), then its two
 * neighbours (wrapping), deduplicated for 1–2 photos. Load jumps 04/12.
 * @param {number} current @param {number} count @returns {number[]}
 */
export function carouselSlides(current, count) {
  if (count <= 0) return [];
  const next = (current + 1) % count;
  const prev = (current - 1 + count) % count;
  return [...new Set([current, next, prev])];
}

/**
 * A small copy (320px, our R2 copy) painted behind the hero while the full
 * photo loads, so the slot shows the photo softly at once instead of an empty
 * sand box (LQIP; lib/cloudinary.js previewPhotoUrl, shared with
 * ProducerCard). Load jumps 04/12.
 * @param {string | undefined} src @returns {Record<string, string> | undefined}
 */
function previewBackground(src) {
  const small = previewPhotoUrl(src);
  // No R2 copy (an outside photo) → no preview.
  return small ? photoBackground(small) : undefined;
}

/** @param {string} url @returns {Record<string, string>} */
function photoBackground(url) {
  return { backgroundImage: `url("${url}")`, backgroundSize: "cover", backgroundPosition: "center" };
}

/**
 * A control on the photo that passes under the sticky header is absent, not a
 * focusable sliver (globals.css [data-chrome-clipped]). Used by both corners.
 * @returns {(el: HTMLDivElement | null) => void} the corner's ref
 */
function useAbsentUnderHeader() {
  const [corner, setCorner] = useState(/** @type {HTMLDivElement | null} */ (null));
  useLayoutEffect(() => {
    if (!corner) return;
    const header = document.querySelector("[data-chrome-track]");
    if (!header) return;
    let frame = 0;
    const measure = () => {
      if (!corner.getClientRects().length) return;
      const clipped = corner.getBoundingClientRect().top < header.getBoundingClientRect().bottom;
      corner.toggleAttribute("data-chrome-clipped", clipped);
      corner.toggleAttribute("inert", clipped);
    };
    const sync = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; measure(); });
    };
    measure();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    observer?.observe(header);
    observer?.observe(corner);
    for (const event of ["scroll", "resize", "pageshow", "popstate"]) {
      window.addEventListener(event, sync, { passive: true });
    }
    return () => {
      for (const event of ["scroll", "resize", "pageshow", "popstate"]) window.removeEventListener(event, sync);
      observer?.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [corner]);
  return setCorner;
}

// The hero corner overlay is mobile-only; the desktop hero stays clean because
// both controls live in the header's quiet-actions row there.
// MEH-1334 (decision 6) made that corner SHARE-only and gave the heart a single
// home in the header row. MEH-1693 reverses the heart half: below lg the row no
// longer renders at all, so the corner carries BOTH circles (share + heart) and
// the row is the desktop-only pair. `onFavorited` is forwarded to the heart so
// the page — not this component — owns the post-save AlertPrefsPanel.
// MEH-1843: verificationDocType / verifiedAt feed the masthead popover body,
// which must match BadgeRow's hero popover word-for-word (both render on the
// same producer page). Passed as narrow scalars rather than the producer object
// to match this component's existing prop style (producerId / producerName /
// verified are all scalars). Absent → getVerifiedPopoverBody falls back to the
// generic dateless sentence, which is still true, just less specific.
// `backButton` (Sapir 22/12): the page's way back (a round arrow, or nothing on
// a direct arrival) on the start corner of the photo or the masthead, opposite
// the heart / share / bell. It replaced the «חזרה למפה» row above the
// gallery. The photo counter is not beside it (bottom end).
export default function ImageGallery({ images = [], producerId = null, producerName = "", logoUrl = null, verified = false, verificationDocType = null, verifiedAt = null, shareUrl = "", onFavorited, updatesButton = null, video = null, backButton = null }) {
  const setHeroActions = useAbsentUnderHeader();
  const setBackCorner = useAbsentUnderHeader();

  const isPreview = usePreviewMode(); // MEH-2916
  const t = useTranslations("gallery");
  // MEH-3395: alt names the business («סנדרה…, תמונה 1») so search, AI answers
  // and screen readers know whose photo it is; no name → the numbered alt.
  const imageAlt = (n) =>
    producerName ? t("image_alt_named", { name: producerName, current: n }) : t("image_alt", { current: n });
  // MEH-1168 P2: the verified "מאומת" seal anchors to the name. For imageless
  // producers the name lives here in the Tinted Masthead (ProducerHeader omits
  // its h1), so the seal is rendered beside it here rather than floating alone
  // in the header badge row below. Label reuses the badge namespace.
  const tBadge = useTranslations("producer.badge");
  const tCommon = useTranslations("common.aria"); // MEH-3271: sheet ✕
  const [current, setCurrent] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [landing] = useState(() => photoLanding(producerId));
  const touchStartX = useRef(null);
  const touchEndX = useRef(null);
  // Keep a ref to the currently displayed image so Lightbox can return focus to it
  const imageButtonRef = useRef(null);
  // MEH-1247: the specific trigger element that opened the lightbox. The desktop
  // editorial grid cells (hero / secondary) have no ref of their own, so restoring
  // focus to `imageButtonRef` (the md:hidden mobile banner) sent focus to a
  // display:none element on desktop → the WAI-ARIA "return focus to invoker"
  // contract broke and the E2E focus assertion flaked. Capture the actual invoker
  // on open and restore focus to it on close (WAI-ARIA dialog pattern).
  const triggerRef = useRef(null);

  const handleTouchStart = useCallback((e) => {
    touchStartX.current = e.touches[0].clientX;
    touchEndX.current = null;
  }, []);

  const handleTouchMove = useCallback((e) => {
    touchEndX.current = e.touches[0].clientX;
  }, []);

  const handleTouchEnd = useCallback(() => {
    if (touchStartX.current === null || touchEndX.current === null) return;
    const diff = touchStartX.current - touchEndX.current;
    const threshold = 50;
    if (Math.abs(diff) > threshold) {
      if (diff > 0) {
        // Swiped left → next (RTL: previous visual)
        setCurrent((c) => (c + 1) % images.length);
      } else {
        // Swiped right → previous (RTL: next visual)
        setCurrent((c) => (c - 1 + images.length) % images.length);
      }
    }
    touchStartX.current = null;
    touchEndX.current = null;
  }, [images.length]);

  // MEH-1047: open the lightbox at a specific image. The desktop editorial
  // grid cells open at their own index; the mobile carousel opens at `current`.
  const openLightbox = useCallback((index, trigger) => {
    setCurrent(index);
    // MEH-1247: remember the invoker so focus returns to it on close.
    if (trigger) triggerRef.current = trigger;
    setLightboxOpen(true);
  }, []);

  // MEH-4623: the owner's «מה מעניין אצלכם» counts every photo the visitor
  // sees large: the one they opened and each one they page or swipe to (the
  // desktop grid shows only the first three, so counting only the open would
  // never reach the rest). lib/item-clicks sends each photo once per load.
  const openPhoto = lightboxOpen ? images[current] : null;
  useEffect(() => {
    if (openPhoto) trackItemClick(producerId, { kind: "photo", item: openPhoto });
  }, [openPhoto, producerId]);

  // MEH-2833: the supergraphic bloom on the imageless masthead — 280px from md;
  // 200px on a phone (CSS below), where board 1's bloom is about half the card.
  const SUPERGRAPHIC_PX = 280;

  // MEH-815: imageless state renders the "Tinted Masthead" editorial hero
  // (Sapir-approved, Claude Design) instead of the old emoji+initials box.
  // Text-led, shorter than the imaged carousel. The producer name is the
  // page's sole <h1> here (ProducerHeader omits its own h1 when imageless,
  // so the name appears exactly once). Surface = green #2e6853 tint over
  // cream at 6% (ADR-019 opacity-on-cream — token + opacity, no hex token).
  // MEH-2833 replaced the tint + מ·ה monogram with sand + the seed supergraphic.
  if (!images.length) {
    return (
      <div
        className="relative w-full rounded-md bg-background border border-border overflow-hidden"
        data-testid="gallery-empty-state"
      >
        {/* MEH-2833 (seed layer, board 1): the masthead is sand
            (background-alt) and carries the logo as a supergraphic at the END
            side, half of it past the edge and cropped by the card's
            overflow-hidden. Phone 200px, md+ 280px; the position below lg is
            MEH-2844's (next comment) — from lg it is vertically centred, as on
            the board (green, terracotta and half the gold visible in RTL).
            Never rotated or mirrored. Replaces the 6% green tint and the מ·ה
            corner monogram. */}
        <div
          className="relative bg-background-alt px-6 pb-6 pt-16 md:pt-20 flex items-end min-h-[120px] md:min-h-[150px]"
          data-testid="gallery-tint-layer"
        >
          {/* MEH-2844 (Sapir 08/11): below lg the bell/share/heart circles
              sit in the top-end corner over the bloom (the lg:hidden cluster
              below), and the green seed ran under the bell (0px at 375/390;
              share and bell both 0px at 768). Below lg the bloom now sits
              lower AND further in, so the nearest seed keeps ≥12px from every
              circle while ≥3 seeds stay visible (the supergraphic rule,
              DESIGN.md «Seed layer»). Measured on the seed shapes, staging
              data: phone (−90/−70, 130px visible) bell 20 / share 20, seeds
              green 100% · sage 65% · terracotta 43%; md (−135/−95, 185px
              visible) bell 18 / share 16 / heart 23, green 100% · sage 68% ·
              terracotta 22%. Lowering alone (−90/−100) cleared the bell but
              left 1½ seeds — rejected. lg+ has no circles on the masthead
              (they move to ProducerHeader's actions row), so the bloom stays
              vertically centred there, as on the board. */}
          <SeedMark
            size={SUPERGRAPHIC_PX}
            className="absolute w-[200px] h-[200px] -bottom-[90px] -end-[70px] md:w-[280px] md:h-[280px] md:-bottom-[135px] md:-end-[95px] lg:bottom-auto lg:top-1/2 lg:-translate-y-1/2 lg:-end-[140px] pointer-events-none select-none"
          />
          {/* MEH-815: h1 rendered unconditionally — ProducerHeader always omits
              its own name h1 when imageless, so the masthead must always supply
              the page's single h1 (guarantees exactly-one-h1 even for the
              backend-impossible empty-name case).
              MEH-1168 P2: the verified seal sits inline after the name (anchored
              to it, not floating in the header badge row). Masthead is otherwise
              unchanged (MEH-815 LOCK). */}
          {/* MEH-2833: the name block stops short of the bloom + a 12px gap,
              so the h1 never sits on a seed at any width. MEH-2844: the bloom
              shows more of itself below lg — 130px on a phone (→ 9rem), 185px
              at md (→ 12.5rem); 140px from lg as before (→ 9.5rem). */}
          <div
            data-testid="masthead-name-block"
            className="relative flex items-center flex-wrap gap-x-3 gap-y-2 max-w-[calc(100%-9rem)] md:max-w-[calc(100%-12.5rem)] lg:max-w-[calc(100%-9.5rem)]"
          >
            {/* MEH-2833: a long single word wraps inside the capped block
                instead of running into the bloom. */}
            <BusinessLogo url={logoUrl} size={64} />
            <PageTitle kind="hero" className="[overflow-wrap:anywhere]">
              {producerName}
            </PageTitle>
            {/* MEH-1358: the masthead seal opens the SAME verification popover
                as the header seal (BadgeRow hero branch) — imageless verified
                producers previously had a static span and no way to open the
                verification story. Content/copy keys and a11y (sheetOnMobile,
                Esc, focus-return) are byte-identical to BadgeRow.jsx; gating
                is unchanged (`verified` = verification_tier === "verified",
                ProducerDetail.jsx). Pill visuals unchanged from MEH-1168. */}
            {verified && (
              <Popover
                role="dialog"
                sheetOnMobile
                closeLabel={tCommon("close")} // MEH-3271: sheet ✕
                // MEH-1593 (surface 5): the masthead's own wrapper is
                // `relative … overflow-hidden`, and it IS this panel's
                // containing block — measured 27/07, 86.75px of the panel was
                // cut off at 1440px (panel bottom 395px vs ancestor bottom
                // 308px). `overlay` portals it out; no avoidRef needed, the
                // panel already had 0 sibling intersections.
                overlay
                contentTestId="badge-tooltip-verified"
                contentClassName="w-64 flex flex-col gap-1.5"
                sheetContentClassName="flex flex-col gap-2"
                trigger={
                  <Pressable
                    type="button"
                    aria-label={tBadge("aria_verified_plain")}
                    data-testid="masthead-verified"
                    data-badge="verified"
                    className="group inline-flex items-center justify-center focus:outline-none"
                  >
                    {/* MEH-2025: bg-accent/10 -> bg-surface-card. Over the masthead's
                        6%-tint-on-cream the accent/10 fill composites to #dfdbcb and
                        text-accent measures 3.77:1 (axe serious, AA needs 4.5). On the
                        solid surface-card fill it measures 5.19:1. Same idiom as the
                        icon-only chip branch in BadgeRow.jsx (bg-surface-card +
                        border-accent/40 + text-accent). */}
                    <span className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-surface-card text-accent text-sm px-2.5 py-0.5 font-medium group-focus-visible:ring-2 group-focus-visible:ring-primary transition">
                      <SealCheck size={16} aria-hidden="true" />
                      {tBadge("verified_label")}
                    </span>
                  </Pressable>
                }
              >
                <span className="flex items-center gap-1.5 font-bold text-sm text-text">
                  <SealCheck size={18} className="text-primary" weight="fill" aria-hidden="true" />
                  {tBadge("verified_popover_title")}
                </span>
                <span className="block text-sm leading-relaxed">
                  {getVerifiedPopoverBody(
                    { verification_doc_type: verificationDocType, verified_at: verifiedAt },
                    tBadge
                  )}
                </span>
                {/* MEH-1840: retargeted /about#verification → /about/process, in
                    lockstep with the identical popover in BadgeRow.jsx. Both render
                    on the producer page, so a split target would send the same copy
                    to two destinations. The /about#verification anchor stays live. */}
                <LocaleLink
                  href="/about/process"
                  className="inline-flex items-center gap-1 font-semibold text-primary hover:text-primary-dark"
                >
                  {tBadge("verified_popover_link")}
                  {/* Forward chevron points LEFT in RTL (MEH-1334 revision-1 #11) */}
                  <CaretLeft size={14} aria-hidden="true" />
                </LocaleLink>
              </Popover>
            )}
            {/* MEH-339: no photo → the chip sits beside the name. */}
            <VideoChip video={video} producerName={producerName} />
          </div>
        </div>
        {/* MEH-1693: imageless masthead — same two-circle hero cluster as the
            imaged branch below. gap-2 matches the grid's own gap so the pair
            reads as one control group. Mutually exclusive with that branch
            (this arm returns early), so only ONE heart mounts per render.
            MEH-2671: top-end corner, order heart → share → bell. */}
        {backButton && (
          <div className="absolute top-2 md:top-3 start-3 z-10 flex items-center" ref={setBackCorner} data-business-actions="plain" data-testid="gallery-back-corner">
            {backButton}
          </div>
        )}
        {producerId && (
          <div className="absolute top-2 md:top-3 end-3 z-10 lg:hidden flex items-center gap-1" ref={setHeroActions} data-gallery-actions="" data-business-actions="plain">
            {/* MEH-2916: the phone's hero heart and share are the mobile twins
                of the desktop row in ProducerHeader, and come out for the same
                reason in the owner's preview — a shared link 404s for the
                recipient while the business is unapproved.

                MEH-2964: `updatesButton` goes too (Sapir, 12/11). It is not
                the owner's own toggle: ProducerUpdatesButton writes through
                lib/favorites-cache and opens LoginPromptModal, so it is a
                visitor subscribe — the same class as the heart beside it.

                ONE gate for all three, not a gate each: this file shipped a
                bug because two near-identical sites drifted apart, and two
                adjacent conditions leave a seam a fourth child can land in. */}
            {!isPreview && (
              <>
                <FavoriteButton
                  producerId={producerId}
                  producerName={producerName}
                  variant="gallery" businessAction
                  onFavorited={onFavorited}
                />
                <ShareButton variant="overlay" businessAction url={shareUrl} title={producerName} />
                {updatesButton}
              </>
            )}
          </div>
        )}
      </div>
    );
  }

  // MEH-1047: a single image keeps the current full-width banner at every
  // breakpoint; 2+ images get the desktop editorial grid (md+) with the
  // mobile carousel kept below (chunk 2 restyles the mobile path).
  const single = images.length === 1;
  // The photo of the card the visitor tapped moves into this page's photo
  // (lib/use-photo-flight.js). One name, one holder: the grid and the carousel
  // are always both mounted.
  const flightName = producerId ? photoFlightName(producerId) : undefined;
  const landsInCell = !single && landing.box === "cell";

  return (
    <>
    {/* MEH-1047: shared relative wrapper so a single FavoriteButton overlays
        the top-start corner of whichever layout is visible (desktop grid hero
        or mobile carousel) — one mount, one /users/me/favorites fetch. */}
    {/* MEH-2593: edge to edge on phones — the -mx-4 cancels the page's px-4
        so the photo meets the screen edges (Airbnb / Wolt place pages). The
        overlay circles live in this wrapper, so they move with it. */}
    <ViewTransition name={landsInCell ? undefined : flightName} share={PHOTO_FLIGHT_CLASS} default="none">
    <div className="relative -mx-4 md:mx-0" data-business-photo={producerId && !isPreview ? "gallery" : undefined}>
    {/* MEH-1047: desktop editorial grid (Direction B) — hero at inline-start
        + tall stacked secondary column (≤2 cells). The bottom cell of a
        stacked pair carries the single view_all (N) overlay pill (gallery.view_all). */}
    {!single && (
      <div
        className={`hidden md:grid gap-2 rounded-xl overflow-hidden border border-accent/30 h-[420px] lg:h-[460px] max-h-[460px] grid-cols-[62%_1fr] ${
          images.length >= 3 ? "grid-rows-2" : ""
        }`}
        data-testid="gallery-grid"
      >
        {/* Hero cell — inline-start; spans both rows when a stacked pair exists */}
        <ViewTransition name={landsInCell ? flightName : undefined} share={PHOTO_FLIGHT_CLASS} default="none">
        <Pressable
          type="button"
          onClick={(e) => openLightbox(0, e.currentTarget)}
          aria-label={t("open_aria", { current: 1 })}
          className={`relative overflow-hidden bg-background-alt focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${
            images.length >= 3 ? "row-span-2" : ""
          }`}
          style={landing.src ? photoBackground(landing.src) : undefined}
          data-testid="gallery-grid-hero"
        >
          {/* MEH-1047 LCP: images[0] is the desktop LCP → eager `priority`.
              The mobile banner (below) is eager for its own breakpoint; every
              other image (secondary cells, off-screen slides) is lazy via
              next/image's default. Responsive dual-tree double-preloads the
              hero on the hidden breakpoint, but `sizes` bounds that fetch
              (~45vw mobile / ~60vw desktop) — accepted art-direction cost. */}
          <ImageWithFallback
            src={images[0]}
            alt={imageAlt(1)}
            fill
            priority
            className="object-cover"
            sizes="(min-width: 1024px) 40vw, 45vw"
          />
        </Pressable>
        </ViewTransition>
        {/* Secondary cells — images[1] (+ images[2] when 3+). */}
        {images.slice(1, 3).map((src, i) => {
          const idx = i + 1;
          const isPillCell = images.length >= 3 && idx === 2;
          return (
            <Pressable
              key={idx}
              type="button"
              onClick={(e) => openLightbox(idx, e.currentTarget)}
              aria-label={
                isPillCell
                  ? t("view_all", { n: images.length })
                  : t("open_aria", { current: idx + 1 })
              }
              className="relative overflow-hidden bg-background-alt focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
              data-testid={isPillCell ? "gallery-grid-pill-cell" : "gallery-grid-cell"}
            >
              <ImageWithFallback
                src={src}
                alt={imageAlt(idx + 1)}
                fill
                className="object-cover"
                sizes="(min-width: 1024px) 25vw, 30vw"
              />
              {isPillCell && (
                <span
                  className="absolute bottom-3 end-3 z-10 inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1.5 text-sm font-label-md text-white shadow-lg pointer-events-none"
                  data-testid="gallery-all-pill"
                >
                  <Images size={16} weight="bold" aria-hidden="true" />
                  {t("view_all", { n: images.length })}
                </span>
              )}
            </Pressable>
          );
        })}
      </div>
    )}
    <div
      // MEH-2593: ~4:3 on phones (was a 208px band), square corners at the
      // screen edge; a single image on md+ stands 380px instead of a strip.
      className={`relative h-[min(78vw,340px)] md:h-[380px] md:rounded-xl overflow-hidden bg-background-alt${single ? "" : " md:hidden"}`}
      style={landing.src && current === 0 ? photoBackground(landing.src) : previewBackground(images[current])}
      data-testid="gallery-carousel"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      <Pressable
        ref={imageButtonRef}
        type="button"
        onClick={(e) => openLightbox(current, e.currentTarget)}
        aria-label={t("open_aria", { current: current + 1 })}
        className="absolute inset-0 w-full h-full focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
      >
        {/* Load jumps (04/12): one <Image> whose src changed on every swipe
            showed the sand box for 1–2 s per photo on a phone. Now the current
            slide AND its neighbours are mounted, each keyed by its index, so
            the next photo is already fetched before the swipe and a photo
            seen once never reloads — the carousel pattern of Swiper /
            Fancybox «preload prev/next». The neighbours keep next/image's
            native lazy loading on purpose: on a phone they sit in the
            viewport (opacity-0), so the browser fetches them at once; on
            desktop this carousel is display:none and a lazy image there is
            never fetched — no wasted download next to the grid. Only the
            current slide is visible; the rest are aria-hidden. */}
        {carouselSlides(current, images.length).map((i) => (
          <ImageWithFallback
            key={i}
            src={images[i]}
            alt={imageAlt(i + 1)}
            aria-hidden={i === current ? undefined : true}
            fill
            priority={i === 0}
            className={`object-cover${i === current ? "" : " opacity-0"}`}
            sizes="(max-width: 768px) 100vw, 60vw"
          />
        ))}
      </Pressable>
      {images.length > 1 && (
        <>
          {/* MEH-1047 chunk 2: thin gold progress bar (replaces the dots).
              Fill width tracks the current slide; decorative — swipe drives
              navigation, tap opens the lightbox for full arrow-key nav. */}
          <div
            className="absolute bottom-0 inset-x-0 h-1 bg-white/30"
            data-testid="gallery-progress"
            aria-hidden="true"
          >
            <div
              className="h-full bg-accent transition-[width] duration-base ease-quart"
              style={{ width: `${((current + 1) / images.length) * 100}%` }}
            />
          </div>
        </>
      )}
    </div>
    {/* MEH-1334: mobile overlay for the imaged state — pinned over the hero
        corner. MEH-2671: moved to top-END (left, RTL) with the heart leading,
        per the Apple/Material bidi rule (actions trail; same order as the
        desktop row: שמירה · שיתוף · עדכונים). z-20 clears the counter chip /
        pill (z-10).
        MEH-1693: the heart is BACK beside the share circle, reclaiming the
        MEH-1047 slot it was pulled from. MEH-1334 decision 6 removed it to
        kill a ❤️-hero/actions-row duplication; that duplication is gone now
        that the row is desktop-only, so the removal's premise no longer
        holds. All three circles (heart, share, bell) share one anatomy from
        components/ui/overlay-icon-button.js — a 32px face in a 44px hit area (MEH-3115) —
        so they match by construction rather than by copied class strings. */}
    {/* Sapir 22/12: the start corner holds the way back alone. The counter
        chip left it for the bottom-end corner (Airbnb's place for it): beside
        «1/3» the arrow read as the gallery's «next» (visual review, 22/12). */}
    {backButton && (
      <div className="absolute top-2 md:top-3 start-3 z-20 flex min-h-touch items-center" ref={setBackCorner} data-business-actions="photo" data-testid="gallery-back-corner">
        {backButton}
      </div>
    )}
    {images.length > 1 && (
      <div
        // A business with a video has «סרטון» in that corner: the counter
        // stands above it.
        className={`absolute end-4 z-10 rounded-full bg-black/55 px-2.5 py-1 text-xs font-label-md text-white numeric pointer-events-none md:hidden ${video ? "bottom-16" : "bottom-4"}`}
        data-testid="gallery-counter"
      >
        {/* .numeric bidi-isolates the fraction so RTL can't flip "1/5" */}
        {current + 1}/{images.length}
      </div>
    )}
    {producerId && (
      <div className="absolute top-2 md:top-3 end-3 z-20 lg:hidden flex items-center gap-1" ref={setHeroActions} data-gallery-actions="" data-business-actions="photo">
        {/* MEH-2964: the IMAGED arm's copy of the hero actions. The imageless
            arm above was gated when the preview shipped (MEH-2916) and this
            one was not — that card's probe fixture had `images: []`, so only
            that arm was ever exercised and a business WITH photos still saw a
            heart and a share in her own preview. One gate, as above. */}
        {!isPreview && (
          <>
            <FavoriteButton
              producerId={producerId}
              producerName={producerName}
              variant="gallery" businessAction
              onFavorited={onFavorited}
            />
            <ShareButton variant="overlay" businessAction url={shareUrl} title={producerName} />
            {updatesButton}
          </>
        )}
      </div>
    )}
    {/* MEH-339: «סרטון» on the cover. Phone: bottom-end (logo bottom-start,
        circles top-end). md+: top-start of the hero, the one free corner
        there («כל התמונות» is bottom-end, the counter is phone-only). */}
    <VideoChip
      video={video}
      producerName={producerName}
      // Sapir 22/12: md+ below the back arrow, which took the top-start corner.
      // Before React knows how the visitor arrived the arrow is in the HTML,
      // hidden (data-from-map-only, globals.css): the chip then takes the
      // corner itself, so it does not move 48px after load.
      className={`absolute bottom-4 end-4 md:bottom-auto md:end-auto md:start-5 z-20 ${backButton ? "md:top-[4.25rem] md:[html:not([data-from-map])_div:has(>[data-from-map-only])~&]:top-5" : "md:top-5"}`}
    />
    {/* MEH-3611: the logo sits on the cover's bottom-start corner, a white
        ring around it (Wolt / Uber Eats / Too Good To Go store pages). That
        corner is free on both layouts: the back arrow is top-start, the
        circles top-end, the counter and «כל התמונות» bottom-end. pointer-events-none so a tap
        there still opens the photo. */}
    <BusinessLogo
      url={logoUrl}
      size={72}
      // React holds the movement up to 500 ms for an eager <img> inside it.
      loading="lazy"
      className="absolute bottom-4 start-4 md:bottom-5 md:start-5 z-10 ring-4 ring-surface shadow-sm pointer-events-none"
    />
    </div>
    </ViewTransition>
    {lightboxOpen && (
      <Lightbox
        images={images}
        startIndex={current}
        onClose={() => {
          setLightboxOpen(false);
          // MEH-1247: return focus to the actual invoker (desktop grid cell or
          // mobile banner), falling back to the mobile banner ref if unknown.
          (triggerRef.current || imageButtonRef.current)?.focus?.();
        }}
      />
    )}
    </>
  );
}
