// @ts-check
"use client";

import { PHOTO_CHIP } from "@/components/ui/overlay-icon-button";
import { surfaceLook } from "@/components/ui/surface-look";
import SeedMark from "@/components/brand/SeedMark";
import { useState, useRef, useCallback, useEffect, useLayoutEffect, ViewTransition } from "react";
import { useTranslations } from "next-intl";
import { Images } from "@phosphor-icons/react";
import ImageWithFallback from "./ImageWithFallback";
import BusinessLogo from "./BusinessLogo";
import FavoriteButton from "@/components/FavoriteButton";
import { usePreviewMode } from "@/lib/preview-mode"; // MEH-2916
import ShareButton from "@/components/ShareButton";
import VideoChip from "./VideoChip"; // MEH-339
import Lightbox from "./LazyLightbox"; // MEH-4467: opens only after a tap, so its code loads then
import { previewPhotoUrl } from "@/lib/cloudinary";
import { hebrewLang } from "@/lib/hebrew-lang";
import PageTitle, { LONG_NAME } from "@/components/ui/PageTitle";
import Box from "@/components/ui/Box";
import Pressable from "@/components/ui/Pressable";
import { PHOTO_FLIGHT_CLASS, photoFlightName, photoLanding } from "@/lib/use-photo-flight";
import { trackItemClick } from "@/lib/item-clicks"; // MEH-4623
import usePhotoSwipe from "@/lib/use-photo-swipe";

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

/** How many small photos when there are more than places: the last place is «+N». @param {number} count @param {number} places */
const thumbCount = (count, places) => (count > places ? places - 1 : count);

/**
 * One small photo over the big one (Baymard; Sapir approved 28/12): a visitor sees that there are
 * more photos and what is in them; «1/3» said only how many.
 * @param {{ src: string, label: string, on: boolean, more?: number, onClick: (e: any) => void }} props
 */
function SmallPhoto({ src, label, on, more, onClick }) {
  return (
    <Pressable
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-current={on ? "true" : undefined}
      className={`relative h-[min(2.75rem,15vw)] w-[min(2.75rem,15vw)] overflow-hidden focus-ring ${surfaceLook("sand", "row", on ? "strong" : "none")} ${on ? "ring-1 ring-primary" : ""}`}
      data-testid="gallery-thumb"
    >
      <ImageWithFallback src={src} alt="" fill className="object-cover" sizes="44px" />
      {more && <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-sm font-label-md text-white" dir="ltr">+{more}</span>}
    </Pressable>
  );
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

// The masthead's bloom keeps 9rem of a phone's line. On a 320px screen, and
// with enlarged text (a container's rem follows it), what is left is narrower
// than an ordinary word, and a word of 8 letters or more needs more room on any
// phone: «המחמצת» was cut in two at 320, «השוקולטריה» up to 375 (30/12).
const mastheadRoom = (/** @type {string} */ name) =>
  /\p{L}{8}/u.test(name)
    ? {
        bloom: "[@container_masthead_(max-width:19rem)]:hidden",
        name: "[@container_masthead_(max-width:19rem)]:max-w-full",
      }
    : {
        bloom: "[@container_masthead_(max-width:16rem)]:hidden",
        name: "[@container_masthead_(max-width:16rem)]:max-w-full",
      };

// The heart, the share and the updates bell are circles in the hero's corner at
// every width (MEH-1693 on a phone; Sapir 28/12 from md too).
// `onFavorited` is forwarded to the heart so
// the page — not this component — owns the post-save AlertPrefsPanel.
// `backButton` (Sapir 22/12): the page's way back (a round arrow, or nothing on
// a direct arrival) on the start corner of the photo or the masthead, opposite
// the heart / share / bell. It replaced the «חזרה למפה» row above the
// gallery. The small photos are not beside it (bottom end).
export default function ImageGallery({ images = [], producerId = null, producerName = "", logoUrl = null, shareUrl = "", onFavorited, updatesButton = null, video = null, backButton = null }) {
  const setHeroActions = useAbsentUnderHeader();
  const setBackCorner = useAbsentUnderHeader();

  const isPreview = usePreviewMode(); // MEH-2916
  const t = useTranslations("gallery");
  // MEH-3395: alt names the business («סנדרה…, תמונה 1») so search, AI answers
  // and screen readers know whose photo it is; no name → the numbered alt.
  const imageAlt = (n) =>
    producerName ? t("image_alt_named", { name: producerName, current: n }) : t("image_alt", { current: n });
  // The phone's small photos: four places. With a video the row stands higher,
  // over «סרטון», at the height of the photo's middle: three leave the middle
  // free, where a tap opens the photo.
  const places = video ? 3 : 4;
  const [current, setCurrent] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [landing] = useState(() => photoLanding(producerId));
  // Keep a ref to the currently displayed image so Lightbox can return focus to it
  const imageButtonRef = useRef(null);
  // MEH-1247: the specific trigger element that opened the lightbox. The photo
  // and the «כל התמונות» pill both open it, so the actual invoker is kept
  // on open and focus returns to it on close (WAI-ARIA dialog pattern).
  const triggerRef = useRef(null);

  const showNext = useCallback(() => setCurrent((c) => (c + 1) % images.length), [images.length]);
  const showPrev = useCallback(
    () => setCurrent((c) => (c - 1 + images.length) % images.length),
    [images.length]
  );
  const swipe = usePhotoSwipe({ onNext: showNext, onPrev: showPrev });

  // MEH-1047: open the lightbox at a specific image.
  // The buttons that call it carry data-replay-tap: a tap before React runs is
  // kept (lib/prehydration-tap-inline.js).
  const openLightbox = useCallback((index, trigger) => {
    setCurrent(index);
    // MEH-1247: remember the invoker so focus returns to it on close.
    if (trigger) triggerRef.current = trigger;
    setLightboxOpen(true);
  }, []);

  // MEH-4623: the owner's «מה מעניין אצלכם» counts every photo the visitor
  // sees large: the one they opened and each one they page or swipe to. lib/item-clicks sends each photo once per load.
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
    const room = mastheadRoom(producerName);
    return (
      <Box tone="cream"
        className="relative w-full overflow-hidden"
        data-testid="gallery-empty-state"
      >
        {/* MEH-2833 (seed layer, board 1): the masthead is sand
            (background-alt) and carries the logo as a supergraphic at the END
            side, half of it past the edge and cropped by the card's
            overflow-hidden. Phone 200px, md+ 280px; the position is
            MEH-2844's (next comment).
            Never rotated or mirrored. Replaces the 6% green tint and the מ·ה
            corner monogram. */}
        <div
          className="[container:masthead/inline-size] relative bg-background-alt px-6 pb-6 pt-16 md:pt-20 flex items-end min-h-[120px] md:min-h-[150px]"
          data-testid="gallery-tint-layer"
        >
          {/* MEH-2844 (Sapir 08/11): the bell/share/heart circles
              sit in the top-end corner over the bloom (the cluster
              below), and the green seed ran under the bell (0px at 375/390;
              share and bell both 0px at 768). The bloom now sits
              lower AND further in, so the nearest seed keeps ≥12px from every
              circle while ≥3 seeds stay visible (the supergraphic rule,
              DESIGN.md «Seed layer»). Measured on the seed shapes, staging
              data: phone (−90/−70, 130px visible) bell 20 / share 20, seeds
              green 100% · sage 65% · terracotta 43%; md (−135/−95, 185px
              visible) bell 18 / share 16 / heart 23, green 100% · sage 68% ·
              terracotta 22%. Lowering alone (−90/−100) cleared the bell but
              left 1½ seeds — rejected. Since 28/12 the circles are here at
              every width, so lg keeps the md position. */}
          <SeedMark
            size={SUPERGRAPHIC_PX}
            className={`${room.bloom} absolute w-[200px] h-[200px] -bottom-[90px] -end-[70px] md:w-[280px] md:h-[280px] md:-bottom-[135px] md:-end-[95px] pointer-events-none select-none`}
          />
          {/* MEH-815: h1 rendered unconditionally — ProducerHeader always omits
              its own name h1 when imageless, so the masthead must always supply
              the page's single h1 (guarantees exactly-one-h1 even for the
              backend-impossible empty-name case).
              No badge here: with a photo or without, all of them are in one row
              under the name (ProducerHeader; Sapir 28/12). */}
          {/* MEH-2833: the name block stops short of the bloom + a 12px gap,
              so the h1 never sits on a seed at any width. MEH-2844: the bloom
              shows 130px on a phone (→ 9rem), 185px from md (→ 12.5rem).
              Where a word would break in two, the bloom goes and the name gets
              the whole line (mastheadRoom). */}
          <div
            data-testid="masthead-name-block"
            className={`relative flex items-center flex-wrap gap-x-3 gap-y-2 max-w-[calc(100%-9rem)] ${room.name} md:max-w-[calc(100%-12.5rem)]`}
          >
            {/* MEH-2833: a long single word wraps inside the capped block
                instead of running into the bloom. */}
            <BusinessLogo url={logoUrl} size={64} />
            <PageTitle kind={producerName.length > LONG_NAME ? "card" : "hero"} className="[overflow-wrap:anywhere]" lang={hebrewLang(producerName)}>
              {producerName}
            </PageTitle>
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
          <div className="absolute top-2 md:top-3 end-3 z-10 flex items-center gap-1" ref={setHeroActions} data-gallery-actions="" data-business-actions="plain">
            {/* MEH-2916: the hero's heart and share come out
                in the owner's preview — a shared link 404s for the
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
      </Box>
    );
  }

  // The photo of the card the visitor tapped moves into this page's photo
  // (lib/use-photo-flight.js). One name, one holder.
  const flightName = producerId ? photoFlightName(producerId) : undefined;

  return (
    <>
    {/* MEH-2593: edge to edge on phones — the -mx-4 cancels the page's px-4
        so the photo meets the screen edges (Airbnb / Wolt place pages). The
        overlay circles live in this wrapper, so they move with it. */}
    <ViewTransition name={flightName} share={PHOTO_FLIGHT_CLASS} default="none">
    <div className="relative -mx-4 md:mx-0" data-business-photo={producerId && !isPreview ? "gallery" : undefined}>
    <div
      // MEH-2593: ~4:3 on phones (was a 208px band), square corners at the
      // screen edge. 28/12 (Sapir): from md one photo as wide as the
      // screen, with the name on it; the rest are behind «כל התמונות».
      // 13rem at least: the small photos sit 3.5rem up and are 2.75rem high,
      // and at 200% text (or 320px) they covered the middle of the photo,
      // where a tap opens it (71-big-text spec, 30/12).
      className="relative h-[max(13rem,min(60vw,340px))] md:h-[var(--cover-h,20rem)] overflow-hidden bg-background-alt"
      style={landing.src && current === 0 ? photoBackground(landing.src) : previewBackground(images[current])}
      data-testid="gallery-carousel"
      {...swipe}
    >
      <Pressable
        ref={imageButtonRef}
        type="button"
        data-replay-tap=""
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
            viewport (opacity-0), so the browser fetches them at once. Only the
            current slide is visible; the rest are aria-hidden. */}
        {carouselSlides(current, images.length).map((i) => (
          <ImageWithFallback
            key={i}
            src={images[i]}
            alt={imageAlt(i + 1)}
            aria-hidden={i === current ? undefined : true}
            fill
            priority={i === 0}
            fetchPriority={i === 0 ? "high" : undefined}
            className={`object-cover${i === current ? "" : " opacity-0"}`}
            sizes="100vw"
          />
        ))}
      </Pressable>
    </div>
    {/* Sapir 22/12: the start corner holds the way back alone: beside
        a photo control the arrow read as the gallery's «next» (visual review, 22/12). */}
    {backButton && (
      <div className="absolute top-2 md:top-3 start-3 md:start-[max(0.75rem,calc(50%-35rem))] z-20 flex min-h-touch items-center" ref={setBackCorner} data-business-actions="photo" data-testid="gallery-back-corner">
        {backButton}
      </div>
    )}
    {images.length > 1 && (
      // 56px up: the business card covers the photo's last 44px on a phone.
      // The end corner: the logo has the start one. «סרטון» stands there too,
      // so with a video they are above it.
      <div className={`absolute end-4 z-20 flex gap-1.5 md:hidden ${video ? "bottom-[6.75rem]" : "bottom-14"}`} data-testid="gallery-thumbs">
        {images.slice(0, thumbCount(images.length, places)).map((src, i) => (
          <SmallPhoto key={src + i} src={src} label={t("thumb_aria", { n: i + 1 })} on={i === current} onClick={() => setCurrent(i)} />
        ))}
        {images.length > places && (
          <SmallPhoto
            src={images[places - 1]}
            label={t("view_all", { n: images.length })}
            on={current >= places - 1}
            more={images.length - places + 1}
            onClick={(e) => openLightbox(Math.max(current, places - 1), e.currentTarget)}
          />
        )}
      </div>
    )}
    {images.length > 1 && (
      <Pressable
        type="button"
        data-replay-tap=""
        onClick={(e) => openLightbox(0, e.currentTarget)}
        className={`absolute bottom-7 end-[max(1rem,calc(50%-35rem))] z-20 hidden min-h-touch items-center gap-1.5 !px-4 text-sm font-label-md text-text focus-ring md:inline-flex ${PHOTO_CHIP}`}
        data-testid="gallery-all-pill"
      >
        <Images size={16} weight="bold" aria-hidden="true" />
        {t("view_all", { n: images.length })}
      </Pressable>
    )}
    {/* MEH-2671: heart, share, bell in the top-END corner (actions trail). The
        three share one anatomy, components/ui/overlay-icon-button.js: a 32px
        face in a 44px hit area (MEH-3115). */}
    {producerId && (
      <div className="absolute top-2 md:top-3 end-3 md:end-[max(0.75rem,calc(50%-35rem))] z-20 flex items-center gap-1" ref={setHeroActions} data-gallery-actions="" data-business-actions="photo">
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
        there («כל התמונות» is bottom-end, the small photos are phone-only). */}
    <VideoChip
      video={video}
      producerName={producerName}
      // Sapir 22/12: md+ below the back arrow, which took the top-start corner.
      // Before React knows how the visitor arrived the arrow is in the HTML,
      // hidden (data-from-map-only, globals.css): the chip then takes the
      // corner itself, so it does not move 48px after load.
      className={`absolute bottom-14 end-4 md:bottom-auto md:end-auto md:start-[max(1rem,calc(50%-35rem))] z-20 ${backButton ? "md:top-[4.25rem] md:[html:not([data-from-map])_div:has(>[data-from-map-only])~&]:top-5" : "md:top-5"}`}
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
