// @ts-check
"use client";
/**
 * Module:   OfferRow
 * Purpose:  The row of an offer list (/rescue, /group-buys, the home bags): a
 *           rail on the start side with the date or hour that matters, the
 *           words, the photo on the end side, and the business's heart on the
 *           photo's corner. The measures are EventEntryRow's, so the four
 *           «מה קורה» tabs read as one list (Sapir 27/12/2026).
 *           `lead`: the first row opens with its photo large, above the row on
 *           a phone and beside it from md. Only with a photo.
 * Does NOT: know what an offer is. BagRow and GroupBuyRow fill the slots.
 *           Events and workshops keep EventEntryRow, which also has the home
 *           page's compact card and saves the event itself, not the business.
 * Related:  components/EventEntryRow.jsx · ui/OfferListMedia.jsx (the photo's
 *           box) · components/CardHeart.jsx (`variant="row"`)
 * History:  MEH-4467 (taken out of BagRow when the group buys joined it).
 */
import { Link } from "@/i18n/navigation";
import CardHeart from "@/components/CardHeart";
import OfferListMedia from "@/components/ui/OfferListMedia";
import { cssUrl } from "@/lib/css-url";
import { optimizeCloudinary } from "@/lib/cloudinary";
import useImageLoads from "@/lib/use-image-loads";

/** For the first heading of `children`: with the photo gone (enlarged text)
 * the heart sits over the words, so the first line leaves its corner free. */
export const OFFER_ROW_TITLE =
  "[@container_offer-row_(max-width:14rem)]:before:float-end [@container_offer-row_(max-width:14rem)]:before:size-8 [@container_offer-row_(max-width:14rem)]:before:content-['']";

/**
 * The photo of a row, or null when there is none or it fails to load (MEH-3894).
 * @param {string | null | undefined} url
 * @param {boolean} lead
 */
export function useOfferPhoto(url, lead) {
  return useImageLoads(
    url ? optimizeCloudinary(url, lead ? { aspectRatio: "16:9", width: 900 } : { aspectRatio: "1:1", width: 224 }) : null,
  );
}

/**
 * @param {{
 *   href: string,
 *   testId: string,
 *   partPrefix: string,
 *   railTestId?: string,
 *   photo: string | null,
 *   tile: import("react").ReactNode,
 *   tileClassName?: string,
 *   badge?: import("react").ReactNode,
 *   lead?: boolean,
 *   rail: import("react").ReactNode,
 *   below?: import("react").ReactNode,
 *   business?: { id?: string | number | null, name?: string | null } | null,
 *   children: import("react").ReactNode,
 * }} props
 *   partPrefix: test ids of the photo parts («<prefix>-image», «<prefix>-lead-photo»).
 *   tile: what the photo's place shows without a photo; badge: drawn on a photo.
 *   below: facts under the words that may run under the photo on a phone.
 */
export default function OfferRow({
  href, testId, partPrefix, railTestId = `${partPrefix}-rail`, photo, tile, tileClassName = "bg-green-50 text-primary", badge = null,
  lead = false, rail, below = null, business = null, children,
}) {
  const big = lead && Boolean(photo);
  const background = photo ? { backgroundImage: cssUrl(photo) } : undefined;
  return (
    <div className="relative [container:offer-row/inline-size]">
      <Link
        href={href}
        data-testid={testId}
        className="relative grid grid-cols-[76px_minmax(0,1fr)_auto] md:grid-cols-[104px_minmax(0,1fr)_auto] md:grid-rows-[auto_1fr] border-b border-border transition hover:bg-surface-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        {big && (
          <div
            aria-hidden="true"
            data-testid={`${partPrefix}-lead-photo`}
            className="col-span-full aspect-[16/9] bg-cover bg-center bg-border md:hidden"
            style={background}
          />
        )}
        <div className="col-start-1 row-span-2 py-4 md:py-5 grid justify-items-center text-center content-start gap-0.5" data-testid={railTestId}>
          {rail}
        </div>
        <div className={`col-start-2 pt-4 md:pt-5 ps-2 pe-3 sm:ps-3 sm:pe-4 min-w-0 ${below ? "" : "row-span-2 pb-4 md:pb-5"}`}>{children}</div>
        {/* Decorative: the row is a link already named by its heading. */}
        <OfferListMedia
          variant="thumbnail"
          aria-hidden="true"
          data-testid={`${partPrefix}-image`}
          className={`col-start-3 md:row-span-2 bg-cover bg-center place-items-center [@container_offer-row_(max-width:14rem)]:hidden ${big ? "hidden md:grid md:!w-[400px] md:!h-[225px]" : "grid"} ${photo ? "bg-border" : tileClassName}`}
          style={background}
        >
          {photo ? badge : tile}
        </OfferListMedia>
        {below && <div className="col-start-2 col-span-2 md:col-span-1 pb-4 md:pb-5 ps-2 sm:ps-3 pe-4 min-w-0">{below}</div>}
      </Link>
      {/* A sibling of the link: a button inside an <a> is invalid. On the large
          photo the heart sits inside it, not on its corner (as on events). */}
      {business?.id && (
        <div className={`absolute top-2 end-2 z-10${big ? " md:top-7 md:end-6" : ""}`}>
          <CardHeart producer={business} variant="row" />
        </div>
      )}
    </div>
  );
}
