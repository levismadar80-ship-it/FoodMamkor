// @ts-check
/**
 * Module:   StockFoodPhoto
 * Purpose:  One food photo beside the text of a page that has no screen or
 *           business of its own to show, cut to the shape the layout asks for.
 *           With `label`, a mark on its corner that it is a sample.
 * Does NOT: show a listed business. A real business's photo goes on such a
 *           page only after that business agreed to it in writing (24/12/2026).
 * Related:  components/join/SampleScreen.jsx (the same mark on a screen) ·
 *           components/EditorialPhoto.jsx (the 16:9 one inside an article)
 * History:  MEH-4467 (creation, 24/12/2026).
 */
import { optimizeCloudinary } from "@/lib/cloudinary";
import { SampleTag } from "@/components/join/SampleScreen";

const MEDIA = "https://res.cloudinary.com/dfzpscjks/image/upload";

/** The site's own food photos, none of them a listed business. */
export const STOCK_FOOD_PHOTOS = {
  produceBox: `${MEDIA}/v1781214835/register/hero-box-produce.jpg`,
  oliveOil: `${MEDIA}/v1781214483/about/olive-oil.jpg`,
};

/** Delivered width: twice the widest column that holds one. */
const PHOTO_PX = 900;

/**
 * @param {{ src: string, alt?: string, label?: string, priority?: boolean, className?: string, imgClassName?: string, testId?: string }} props
 *   alt: "" when the text beside it already says what it shows.
 */
export default function StockFoodPhoto({ src, alt = "", label, priority = false, className = "", imgClassName = "aspect-[4/3]", testId }) {
  return (
    <figure className={`relative ${label ? "pt-5" : ""} ${className}`} data-testid={testId}>
      {/* eslint-disable-next-line @next/next/no-img-element -- REUSES: ProducerCard.jsx, the photo through optimizeCloudinary */}
      <img
        src={optimizeCloudinary(src, { width: PHOTO_PX })}
        alt={alt}
        fetchPriority={priority ? "high" : undefined}
        loading={priority ? undefined : "lazy"}
        className={`w-full rounded-lg bg-border object-cover ${imgClassName}`}
      />
      {label ? <SampleTag text={label} /> : null}
    </figure>
  );
}
