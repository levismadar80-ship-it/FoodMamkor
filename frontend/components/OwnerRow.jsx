// @ts-check
"use client";
/**
 * Module:   OwnerRow
 * Purpose:  The one way a page names the business behind a thing (a recipe, a
 *           workshop, an event, a surprise bag, a group buy): its logo or
 *           initial, its name, then its rating and town, as one link with a
 *           chevron (the Eventbrite «Organized by» / Airbnb «Meet your host» row).
 * Does NOT: take free content. What it says comes from `business` alone, so it
 *           reads the same on every page. Without an href it is a plain row.
 * Related:  components/business/EntityHead.jsx (every page's head holds it) ·
 *           components/BusinessLink.jsx (a list's link to a business page)
 * History:  MEH-2538 · MEH-3611 (the logo) · MEH-4821 (one content for every page)
 */
import { CaretLeft } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import BusinessLink from "@/components/BusinessLink";
import Avatar from "@/components/ui/Avatar";
import BusinessRating from "@/components/ui/BusinessRating";
import { cardReviewCountOnly, hasCardRating } from "@/lib/rating-gate";
import { optimizeCloudinary } from "@/lib/cloudinary";
import { useCityLabel } from "@/lib/place-names-context";
import { hebrewLang } from "@/lib/hebrew-lang";

/**
 * @param {{ business: { name: string, href?: string | null, logo_url?: string | null, city?: string | null, avg_rating?: number | null, reviews_count?: number }, role?: "organizer" | null, testId: string }} props
 */
export default function OwnerRow({ business, role = null, testId }) {
  const t = useTranslations("events.detail");
  const cityLabel = useCityLabel();
  const rated = hasCardRating(business) || Boolean(cardReviewCountOnly(business));
  const city = business.city ? cityLabel(business.city) : null;
  const body = (
    <>
      {business.logo_url ? (
        <Avatar src={optimizeCloudinary(business.logo_url, { width: 88 })} size={44} fit="contain" aria-hidden="true" className="shrink-0 bg-surface border border-border" />
      ) : (
        <Avatar name={business.name} fallback="" size={44} tone="soft" aria-hidden="true" letterClassName="font-headline-md text-lg font-bold" />
      )}
      <span className="min-w-0 flex-1">
        {role === "organizer" && <span className="block text-xs text-fg-muted">{t("organized_by")}</span>}
        <span className="block font-medium text-text leading-snug line-clamp-2" lang={hebrewLang(business.name)}><bdi>{business.name}</bdi></span>
        {(rated || city) && (
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-fg-muted">
            <BusinessRating business={business} testId={testId} />
            {city && <span>{city}</span>}
          </span>
        )}
      </span>
      {business.href && <CaretLeft size={18} className="shrink-0 text-primary ltr:rotate-180" aria-hidden="true" />}
    </>
  );
  const box = "flex items-center gap-3 min-h-[48px]";
  return business.href ? (
    <BusinessLink href={business.href} data-business-link="" data-testid={testId} className={`${box} rounded-md focus-ring`}>{body}</BusinessLink>
  ) : (
    <div data-business-link="" data-testid={testId} className={box}>{body}</div>
  );
}
