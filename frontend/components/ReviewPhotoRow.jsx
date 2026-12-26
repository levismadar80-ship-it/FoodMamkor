// @ts-check
"use client";
/**
 * Module:   ReviewPhotoRow
 * Purpose:  A published review's photos (MEH-3034): one row of 72px squares
 *           under the text; a tap opens the full-screen viewer at that photo.
 *           Nothing at all for a review without photos.
 * Does NOT: decide which photos are public (the server drops the ones the
 *           admin hid) or own the viewer (components/Lightbox.jsx, the
 *           business gallery's).
 * Related:  components/ReviewsSection.jsx, components/ReviewPhotoPicker.jsx
 * History:  MEH-3034 (creation).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import Lightbox from "@/components/LazyLightbox";
import ImageWithFallback from "@/components/ImageWithFallback";
import Pressable from "@/components/ui/Pressable";

const THUMB_PX = 72;

/** @param {{ photos?: string[], authorName: string }} props */
export default function ReviewPhotoRow({ photos, authorName }) {
  const t = useTranslations("reviews");
  const [open, setOpen] = useState(/** @type {number | null} */ (null));
  if (!photos || photos.length === 0) return null;
  const alt = t("photo_alt", { name: authorName });
  return (
    <>
      <div className="mt-3 flex flex-wrap gap-2" data-testid="review-photos">
        {photos.map((url, i) => (
          <Pressable
            key={url}
            onClick={() => setOpen(i)}
            className="overflow-hidden rounded-lg"
            // One name per button (its number when there are several); the
            // image inside is decorative, so the name is not read twice.
            aria-label={photos.length > 1 ? `${alt} ${i + 1}` : alt}
            data-testid="review-photo"
          >
            <ImageWithFallback
              src={url}
              alt=""
              width={THUMB_PX}
              height={THUMB_PX}
              optimizeWidth={THUMB_PX * 2}
              className="h-[72px] w-[72px] object-cover"
            />
          </Pressable>
        ))}
      </div>
      {open !== null && (
        <Lightbox images={photos} startIndex={open} onClose={() => setOpen(null)} />
      )}
    </>
  );
}
