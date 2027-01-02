// @ts-check
/**
 * Module:   StockFoodPhoto
 * Purpose:  One food photo beside the text of a page that has no screen or
 *           business of its own to show, cut to the shape the layout asks for.
 * Does NOT: show a listed business. A real business's photo goes on such a
 *           page only after that business agreed to it in writing (24/12/2026).
 * Related:  components/EditorialPhoto.jsx (the 16:9 one inside an article)
 * History:  MEH-4467 (creation, 24/12/2026).
 */
import { optimizeCloudinary } from "@/lib/cloudinary";
import { surfaceLook } from "@/components/ui/surface-look";

const MEDIA = "https://res.cloudinary.com/dfzpscjks/image/upload";

/** The site's own food photos, none of them a listed business. */
export const STOCK_FOOD_PHOTOS = {
  produceCrates: `${MEDIA}/v1781214583/home/hero-produce.jpg`,
  oliveOil: `${MEDIA}/v1781214483/about/olive-oil.jpg`,
};

/** Delivered width: twice the widest column that holds one. */
const PHOTO_PX = 900;

/**
 * @param {{ src: string, alt?: string, priority?: boolean, className?: string, imgClassName?: string, testId?: string }} props
 *   alt: "" when the text beside it already says what it shows.
 */
export default function StockFoodPhoto({ src, alt = "", priority = false, className = "", imgClassName = "aspect-[4/3]", testId }) {
  return (
    <figure className={className} data-testid={testId}>
      {/* eslint-disable-next-line @next/next/no-img-element -- REUSES: ProducerCard.jsx, the photo through optimizeCloudinary */}
      <img
        src={optimizeCloudinary(src, { width: PHOTO_PX })}
        alt={alt}
        fetchPriority={priority ? "high" : undefined}
        loading={priority ? undefined : "lazy"}
        className={`${surfaceLook("sand", "card", "none")} w-full object-cover ${imgClassName}`}
      />
    </figure>
  );
}
