// @ts-check
"use client";
/**
 * Module:   ProductThumb
 * Purpose:  A product's photo, square unless the caller says otherwise, or — when it has none
 *           or the photo fails to load — the typographic no-photo cell: the
 *           product's initial on a sand tint, the lead card's no-photo color (MEH-1305 E, MEH-4467), never an
 *           icon. One look for the product row and the product photo on a
 *           business page, and a line of the order sheet.
 * Does NOT: decide the size (the caller's `className`), or name the product when a photo is shown: the row or line it sits
 *           in already says the name, so the photo is decorative (`alt=""`,
 *           MEH-3271). The no-photo cell keeps its «אין תמונה ל…» label.
 *           The product sheet's wide no-photo band is its own shape
 *           (ProductSheet.jsx, MEH-1901) and does not use this.
 * Related:  app/[locale]/producer/[id]/components/ProducerSections.jsx (row),
 *           ProductPhotoGrid.jsx beside it (the large photos),
 *           components/public/OrderSheetLines.jsx (order sheet), lib/cloudinary.js
 * History:  MEH-4002 (moved out of the business-page row when the order sheet
 *           became its second user — rule of two, MEH-3612)
 */

import { useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";

import { IMAGE_RATIOS, optimizeCloudinary } from "@/lib/cloudinary";
import { softPhoto } from "@/lib/soft-photo";

/**
 * @param {{
 *   src?: string | null,
 *   name: string,
 *   className: string,
 *   px: number,
 *   initialClassName?: string,
 *   decorative?: boolean,
 *   ratio?: string,
 *   onFail?: () => void,
 * }} props `px` is the drawn size; the photo is fetched at twice that.
 * `decorative`: the no-photo cell is hidden from screen readers too, where
 * the name beside it is already read and «אין תמונה ל…» is only noise.
 * `ratio`: the crop, square unless the caller's box is another shape.
 * `onFail`: the photo did not load; for a caller that shows no cell then.
 */
export default function ProductThumb({ src, name, className, px, initialClassName = "text-2xl", decorative = false, ratio = IMAGE_RATIOS.square, onFail }) {
  const t = useTranslations();
  const img = src ? optimizeCloudinary(src, { aspectRatio: ratio, width: px * 2 }) : null;
  // MEH-1976: the src whose load failed (Cloudinary 401, MEH-1925).
  const [failedSrc, setFailedSrc] = useState(/** @type {string | null} */ (null));
  const hasPhoto = Boolean(img) && img !== failedSrc;
  // As wide as its card, the photo takes the card's corners; else its own.
  const corners = /(^|\s)w-full(\s|$)/.test(className) ? "" : "rounded-md";
  return (
    <div className={`relative flex-shrink-0 overflow-hidden bg-background ${corners} ${className}`} data-testid="product-thumb">
      {hasPhoto ? (
        <Image ref={softPhoto} src={/** @type {string} */ (img)} alt="" fill className="object-cover" sizes={`${px}px`} onError={() => { setFailedSrc(img); onFail?.(); }} />
      ) : (
        <div
          className="w-full h-full bg-background-alt flex items-center justify-center"
          {...(decorative ? { "aria-hidden": true } : { "aria-label": t("producer.card.aria.image_missing", { name }), role: "img" })}
        >
          <span className={`font-headline-md text-primary/70 ${initialClassName}`} aria-hidden="true">
            {name?.trim()?.[0] || "•"}
          </span>
        </div>
      )}
    </div>
  );
}
