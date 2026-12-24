// @ts-check
import { Link } from "@/i18n/navigation";
import { optimizeCloudinary } from "@/lib/cloudinary";
import { producerPath } from "@/lib/producer-path";

/**
 * Module:   BusinessPhoto
 * Purpose:  A real listed business by its own photo, with its name and city
 *           under it, the whole block a link to its shop. For pages that talk
 *           about businesses and should show one.
 * Does NOT: pick the business (lib/join-type-listing.js does) or stand in for
 *           the business card of a list (ProducerCard.jsx).
 * Related:  app/[locale]/join/for/[type]/page.js · app/[locale]/about/why-local/page.js
 * History:  MEH-4467 (creation, 24/12/2026).
 */

/** Delivered width: a wide photo and a small one, twice the column it fills. */
export const PHOTO_LARGE_PX = 800;
export const PHOTO_SMALL_PX = 400;

/**
 * @param {{
 *   biz: { name: string, slug?: string | null, city?: string, photo?: string },
 *   width?: number, priority?: boolean, imgClassName?: string, "data-testid"?: string,
 * }} props
 */
export default function BusinessPhoto({ biz, width = PHOTO_SMALL_PX, priority = false, imgClassName = "aspect-square", "data-testid": testId }) {
  return (
    <Link href={producerPath(biz) || "/producers"} className="group block rounded-lg focus-ring" data-testid={testId}>
      {/* eslint-disable-next-line @next/next/no-img-element -- REUSES: ProducerCard.jsx, the photo through optimizeCloudinary */}
      <img
        src={optimizeCloudinary(biz.photo, { width })}
        alt=""
        fetchPriority={priority ? "high" : undefined}
        loading={priority ? undefined : "lazy"}
        className={`w-full rounded-lg object-cover ${imgClassName}`}
      />
      <span className="mt-2 block text-sm leading-snug">
        <span className="font-semibold text-text underline-offset-4 group-hover:underline">{biz.name}</span>
        {biz.city ? <span className="block text-fg-muted">{biz.city}</span> : null}
      </span>
    </Link>
  );
}
