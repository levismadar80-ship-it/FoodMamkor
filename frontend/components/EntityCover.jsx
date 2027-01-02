// @ts-check
"use client";
/**
 * Module:   EntityCover
 * Purpose:  The masthead of an entity detail page — the entity's photo and an
 *           actions corner (save and share); with no photo, the corner alone. MEH-3461: the date tile it
 *           used to carry went unused after MEH-2989 and is gone.
 * Does NOT: fetch anything, or choose the actions (save and share; calendar lives in the details card).
 * Related:  app/[locale]/events/[id]/EventDetailClient.jsx ·
 *           app/[locale]/experiences/[id]/ExperienceDetailClient.jsx.
 * History:  MEH-2548 (event cover) · MEH-2549 (experience copy of it) ·
 *           MEH-2559 (save heart corner) · MEH-2992 (one shared component —
 *           the two pages carried byte-identical copies).
 */
import { WIDE_PICTURE } from "@/components/ui/surface-look";
import { cssUrl } from "@/lib/css-url";
import { optimizeCloudinary, IMAGE_RATIOS } from "@/lib/cloudinary";
import useImageLoads from "@/lib/use-image-loads";

/**
 * The photo of an entity page as it will be drawn, or null when there is none
 * or it did not load. EntityHead asks too: it overlaps only a photo that is there.
 * @param {string | null | undefined} imageUrl
 */
export function useCoverPhoto(imageUrl) {
  return useImageLoads(imageUrl ? optimizeCloudinary(imageUrl, { aspectRatio: IMAGE_RATIOS.banner, width: 1280 }) : null);
}

/**
 * @param {object}   props
 * @param {string=}  props.imageUrl   Cloudinary URL; falsy → no picture, only the corner actions.
 * @param {string}   props.alt        Accessible name of the photo (the title).
 * @param {React.ReactNode=} props.actions  Corner actions: the heart, then share, as on a recipe.
 * @param {React.ReactNode=} props.children  Drawn on the photo, only when it is there.
 * @param {string}   props.testIdPrefix  "event" → event-cover / -cover-actions.
 */
export default function EntityCover({ imageUrl, alt, actions, testIdPrefix, children }) {
  // MEH-3894: a cover that fails to load is no cover, not an empty frame.
  const cover = useCoverPhoto(imageUrl);
  // 24/12/2026: no photo → the page starts at its title. The flat green block
  // with a small icon was the first and biggest thing on the screen and said
  // nothing. Zero height. On a phone the heart floats, so a long title wraps
  // around it; from lg it ends where the title column does (424px = the
  // 360px side card, the 48px gap and the page's 16px), never on the card.
  if (!cover) {
    if (!actions) return null;
    return (
      <div className="relative z-10 mx-auto h-0 max-w-7xl px-4" data-testid={`${testIdPrefix}-no-cover`}>
        <div className="float-end relative flex items-center gap-2 mt-8 ms-3 me-3 lg:float-none lg:absolute lg:top-5 lg:end-[424px] lg:m-0" data-testid={`${testIdPrefix}-cover-actions`}>
          {actions}
        </div>
      </div>
    );
  }
  return (
    <div className="relative max-w-7xl mx-auto lg:px-4 lg:pt-6">
      {/* MEH-2559: the save heart on the cover's corner — the corner the recipe
          and business pages use. Share is beside it since 29/12/2026 (Sapir):
          one place for it on every page. */}
      {actions && (
        <div className="absolute top-3 end-3 lg:top-9 lg:end-7 z-10 flex items-center gap-2" data-testid={`${testIdPrefix}-cover-actions`}>
          {actions}
        </div>
      )}
      <div
        data-testid={`${testIdPrefix}-cover`}
        data-entity-photo=""
        className={`h-[210px] md:h-[300px] lg:h-[min(380px,40svh)] bg-cover bg-center ${WIDE_PICTURE}`}
        style={{ backgroundImage: cssUrl(cover) }}
        role="img"
        aria-label={alt}
      />
      {children}
    </div>
  );
}
