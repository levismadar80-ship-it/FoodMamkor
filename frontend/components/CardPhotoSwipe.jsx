// @ts-check
"use client";
/**
 * Module:   CardPhotoSwipe
 * Purpose:  The other photos of a business, over the large card's own photo: a
 *           sideways finger brings the next one in, and dots say where it is.
 *           The browser's own scrolling and snapping, so it follows the finger,
 *           runs in the page's direction and leaves an up or down finger to the
 *           page. A tap still opens the business: this sits inside its link.
 * Does NOT: load another photo before the first touch (a list has many cards),
 *           or show anywhere but the large card on a phone.
 * Related:  components/ProducerCard.jsx (mounts it), lib/card-view.js.
 * History:  MEH-4467 (Sapir 28/12/2026).
 */
import { useState } from "react";
import Image from "next/image";
import { CARD_PHOTOS } from "@/lib/delivery-fee";
import { IMAGE_RATIOS, optimizeCloudinary } from "@/lib/cloudinary";

/** @param {{ images: string[], name: string }} props */
export default function CardPhotoSwipe({ images, name }) {
  const [touched, setTouched] = useState(false);
  const [index, setIndex] = useState(0);
  const [broken, setBroken] = useState(/** @type {string[]} */ ([]));
  const photos = images.slice(0, CARD_PHOTOS).filter((url) => !broken.includes(url));
  if (photos.length < 2) return null;
  return (
    <>
      <div
        data-testid="card-photo-swipe"
        // Chrome makes a scrolling box a Tab stop of its own; the card is one.
        tabIndex={-1}
        className="scrollbar-hide absolute inset-0 flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain"
        onTouchStart={() => setTouched(true)}
        onPointerDown={() => setTouched(true)}
        onScroll={(event) => {
          setTouched(true);
          const { scrollLeft, clientWidth } = event.currentTarget;
          if (clientWidth > 0) setIndex(Math.round(Math.abs(scrollLeft) / clientWidth));
        }}
      >
        {/* The card's own photo shows through the first, empty place. */}
        {photos.map((url, i) => (
          <span key={url} className={`relative h-full w-full shrink-0 snap-start snap-always ${i > 0 ? "bg-background" : ""}`}>
            {i > 0 && touched && (
              <Image src={optimizeCloudinary(url, { aspectRatio: IMAGE_RATIOS.square, width: 828 })} alt={name} fill
                loading="eager" sizes="100vw"
                onError={() => setBroken((urls) => [...urls, url])} className="object-cover object-center" />
            )}
          </span>
        ))}
      </div>
      <span data-testid="card-photo-dots" className="pointer-events-none absolute bottom-3 end-3 flex gap-1 rounded-full bg-black/45 px-2 py-1.5">
        {photos.map((url, i) => (
          <span key={url} className={`size-1.5 rounded-full bg-white ${i === index ? "" : "opacity-50"}`} />
        ))}
      </span>
    </>
  );
}
