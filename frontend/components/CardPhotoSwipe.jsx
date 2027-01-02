// @ts-check
"use client";
/**
 * Module:   CardPhotoSwipe
 * Purpose:  More photos over the large card's own photo: first two products of the
 *           business, each with its name and price, then its other photos. A
 *           sideways finger brings the next one in, and dots say where it is.
 *           The browser's own scrolling and snapping, so it follows the finger,
 *           runs in the page's direction and leaves an up or down finger to the
 *           page. A tap still opens the business: this sits inside its link.
 * Touches:  GET /search/card-products, one answer for every card on the page.
 * Does NOT: load another photo before the first touch (a list has many cards),
 *           or show anywhere but the large card on a phone.
 * Related:  components/ProducerCard.jsx (mounts it), lib/card-view.js,
 *           backend/app/services/product_search.py (chooses the products).
 * History:  MEH-4467 (Sapir 28/12/2026; the products the same day, as Wolt).
 */
import Dot from "@/components/ui/Dot";
import { PHOTO_TAG } from "@/components/ui/overlay-icon-button";
import { useState } from "react";
import Image from "next/image";
import ProductPrice from "@/components/ProductPrice";
import { CardProductsSchema } from "@/lib/api-responses";
import { CARD_PHOTOS } from "@/lib/delivery-fee";
import { IMAGE_RATIOS, optimizeCloudinary } from "@/lib/cloudinary";
import { useApi } from "@/lib/use-api";
import { surfaceLook } from "@/components/ui/surface-look";

/** @typedef {Parameters<typeof ProductPrice>[0]["product"] & { name: string, image_url: string }} CardProduct */
/** @typedef {{ url: string, product?: CardProduct }} Slide */

/** @param {unknown} data @returns {Map<string, CardProduct[]>} */
function byBusiness(data) {
  const parsed = CardProductsSchema.safeParse(data);
  return new Map((parsed.success ? parsed.data : []).map((row) => [String(row.producer_id), row.products]));
}

/** The card's own photo, then products, then what is left of the business's photos.
 *  @param {string[]} images @param {CardProduct[]} products @returns {Slide[]} */
function slidesOf(images, products) {
  const [cover, ...others] = images;
  /** @type {Slide[]} */
  const slides = [{ url: cover }, ...products.map((product) => ({ url: product.image_url, product })), ...others.map((url) => ({ url }))];
  return slides.filter(({ url }, i) => slides.findIndex((slide) => slide.url === url) === i);
}

/** @param {{ producerId: string | number, images: string[], name: string }} props */
export default function CardPhotoSwipe({ producerId, images, name }) {
  const { data } = useApi("/search/card-products", {
    transform: byBusiness,
    view: "by-business",
    revalidateIfStale: false, // one answer for the whole site: cards that mount later reuse it
  });
  // The photos stay as they were at the first touch: an answer that comes later
  // must not change them under the finger.
  const [taken, setTaken] = useState(/** @type {Slide[] | null} */ (null));
  const [index, setIndex] = useState(0);
  const [broken, setBroken] = useState(/** @type {string[]} */ ([]));
  const all = taken ?? slidesOf(images, data?.get(String(producerId)) ?? []);
  const slides = all.filter(({ url }) => !broken.includes(url)).slice(0, CARD_PHOTOS);
  if (slides.length < 2) return null;
  // A photo that failed leaves the strip shorter, and the browser rests on its last one.
  const shown = Math.min(index, slides.length - 1);
  const take = () => setTaken((was) => was ?? all);
  return (
    <>
      <div
        // A new strip when the products add photos to it. Safari on an iPhone keeps a
        // right-to-left strip's distance from its LEFT end when it grows, so one that
        // stood on the first photo opened on the second by itself.
        key={Math.min(all.length, CARD_PHOTOS)}
        data-testid="card-photo-swipe"
        // The card hides the business's badges over a product: «ללא גלוטן» beside
        // a product's name reads as said of that product (.claude/rules/labels.md).
        data-shows-product={slides[shown].product ? "" : undefined}
        // One pixel lower than the photo: on an iPhone the card's own photo showed as
        // a dark line under the others.
        // Chrome makes a scrolling box a Tab stop of its own; the card is one.
        tabIndex={-1}
        className="scrollbar-hide absolute inset-x-0 top-0 -bottom-px flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain"
        onTouchStart={take}
        onPointerDown={take}
        onScroll={(event) => {
          take();
          const { scrollLeft, clientWidth } = event.currentTarget;
          if (clientWidth > 0) setIndex(Math.round(Math.abs(scrollLeft) / clientWidth));
        }}
      >
        {/* The card's own photo shows through the first, empty place. */}
        {slides.map(({ url, product }, i) => (
          <span key={url} className={`relative h-full w-full shrink-0 snap-start snap-always ${i > 0 ? "bg-background" : ""}`}>
            {i > 0 && taken && (
              <Image src={optimizeCloudinary(url, { aspectRatio: IMAGE_RATIOS.square, width: 828 })} alt={product?.name ?? name} fill
                loading="eager" sizes="100vw"
                onError={() => setBroken((urls) => [...urls, url])} className="object-cover object-center" />
            )}
            {product && (
              <span data-testid="card-photo-product"
                // One line in a pill: the lines under a price (a deal, a sale's last day) are on the business page.
                className={`${surfaceLook("white", "round", "none")} absolute bottom-[calc(0.75rem+1px)] start-3 flex max-w-[calc(100%-5.5rem)] items-baseline gap-2 px-3 py-1 text-sm text-text [&_.block]:hidden`}>
                <span className="own-direction min-w-0 truncate">{product.name}</span>
                <span className="shrink-0 font-semibold"><ProductPrice product={product} /></span>
              </span>
            )}
          </span>
        ))}
      </div>
      <span data-testid="card-photo-dots" className={`pointer-events-none absolute bottom-3 end-3 flex gap-1 px-2 py-1.5 ${PHOTO_TAG}`}>
        {slides.map(({ url }, i) => (
          <Dot key={url} data-testid="card-photo-dot" tone="ink" size="sm" className={i === shown ? "" : "opacity-50"} />
        ))}
      </span>
    </>
  );
}
