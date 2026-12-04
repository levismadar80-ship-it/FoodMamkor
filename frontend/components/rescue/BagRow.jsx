// @ts-check
"use client";

import { Link } from "@/i18n/navigation";
import { rescueOfferPath } from "@/lib/producer-path";
import { useTranslations } from "next-intl";
import { Basket, Star } from "@phosphor-icons/react";

import { cssUrl } from "@/lib/css-url";
import { optimizeCloudinary } from "@/lib/cloudinary";
import useImageLoads from "@/lib/use-image-loads";
import { israelTime, shekels, walkingMinutes, worthAgorot } from "@/lib/rescue";
import StruckPrice from "@/components/ui/StruckPrice";
import { useNow } from "@/lib/use-israel-today";

// "עוד שעה" lights up when the pickup window opens within this many ms.
const SOON_MS = 3_600_000;
// The cover is full card width: 2× a 390 phone's card, and the logo disc at 2×.
const COVER_WIDTH = 720;
const LOGO_WIDTH = 72;

/** True when pickup starts within the next hour (and has not started yet). */
function startsSoon(iso, now) {
  if (!iso) return false;
  const start = new Date(iso).getTime();
  if (Number.isNaN(start)) return false;
  const ahead = start - now;
  return ahead > 0 && ahead <= SOON_MS;
}

/**
 * Module:   BagRow
 * Purpose:  One rescue bag as a card (Sapir 04/12/2026, «כמו Too Good To
 *           Go»): the business photo on top with how many are left and who
 *           packs it, then what is usually inside, the pickup window, the
 *           rating, and the price against the declared worth.
 * Does NOT: reserve anything. The row is a link to the bag's own page
 *           (MEH-3586, the Too Good To Go pattern), which carries the details
 *           and the reserve button.
 * Related:  components/rescue/RescueList.jsx and RescueHomeModule.jsx (both
 *           render this), lib/rescue.js (every unit it formats)
 * History:  MEH-2648 (creation) · rescue-home redesign (events-row language)
 *           · MEH-3586 (opens the bag page, was the business page)
 *           · MEH-3823 (contents on two lines; worth read aloud with the price)
 *           · 04/12/2026 photo card (was a row in the events-list language)
 *
 * @param {{ offer: import("@/types/entities").RescueOffer, headingTag?: "h2" | "h3" }} props
 */
export default function BagRow({ offer, headingTag = "h3" }) {
  const now = useNow(); // MEH-3987: never the clock in a component body
  const t = useTranslations("rescue");
  const producer = offer?.producer;
  // MEH-3894: a photo that fails to load shows the basket tile, not a grey box.
  // Called before the early return (rules of hooks).
  const image = useImageLoads(
    producer?.image_url ? optimizeCloudinary(producer.image_url, { aspectRatio: "16:9", width: COVER_WIDTH }) : null,
  );
  const logo = useImageLoads(
    producer?.logo_url ? optimizeCloudinary(producer.logo_url, { aspectRatio: "1:1", width: LOGO_WIDTH }) : null,
  );
  if (!producer) return null;

  const price = shekels(offer.price_agorot);
  const worth = shekels(worthAgorot(offer));
  const from = israelTime(offer.pickup_start);
  const until = israelTime(offer.pickup_end);
  const soon = startsSoon(offer.pickup_start, now.getTime());
  const minutes = walkingMinutes(offer.distance_km);
  const items = (offer.typical_items || []).filter(Boolean).join(", ");
  const hasDistance = offer.distance_km !== null && offer.distance_km !== undefined;
  const where = producer.location_address || producer.location_city || producer.city || "";

  // h3 under the home block's h2; h2 on /rescue, whose only heading is the h1.
  const Heading = headingTag;
  const thumbBg = image ? { backgroundImage: cssUrl(image) } : undefined;
  // MEH-3704: the public rating; none yet = no star, never «0».
  const rating = typeof producer.avg_rating === "number" && producer.avg_rating > 0 ? producer.avg_rating.toFixed(1) : null;

  return (
    <Link
      href={rescueOfferPath(offer) || "/rescue"}
      data-testid="rescue-bag-row"
      className="group block h-full rounded-xl overflow-hidden border border-border bg-surface-card shadow-sm transition hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      {/* The cover (Sapir 04/12/2026: «כמו Too Good To Go»): the business
          photo, how many are left, and who packs the bag. Decorative image;
          the link is named by the heading. No photo gets the brand tile with
          the basket, never an empty box. */}
      <div
        data-testid="rescue-row-image"
        className={`relative h-36 md:h-40 bg-cover bg-center ${image ? "bg-border" : "bg-primary text-white grid place-items-center"}`}
        style={thumbBg}
      >
        {image ? null : <Basket aria-hidden="true" size={40} weight="regular" className="opacity-80 -mt-6" />}
        {/* The only gold on the card: the stock count is what makes someone hurry. */}
        <span
          className="absolute top-2 start-2 rounded-full bg-white/95 px-2.5 py-1 text-xs font-bold text-gold-deep shadow-sm"
          data-testid="rescue-row-stock"
        >
          {t("row.left_short", { count: offer.qty_left })}
        </span>
        {soon && (
          <span
            className="absolute top-2 end-2 rounded-full bg-primary px-2.5 py-1 text-xs font-bold text-white shadow-sm"
            data-testid="rescue-row-soon"
          >
            {t("row.soon")}
          </span>
        )}
        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/65 to-transparent" />
        <div className="absolute bottom-2 start-3 end-3 flex items-center gap-2 min-w-0">
          {logo && (
            <span
              aria-hidden="true"
              className="w-9 h-9 shrink-0 rounded-full bg-white bg-cover bg-center border-2 border-white"
              style={{ backgroundImage: cssUrl(logo) }}
            />
          )}
          <Heading
            className="font-headline-md text-lg font-bold text-white leading-snug truncate drop-shadow"
            data-testid="rescue-row-name"
          >
            {producer.name}
          </Heading>
        </div>
      </div>

      <div className="p-3">
        {/* MEH-3823: two lines, not one — a single truncated line cut the
            contents mid-word («בער…»). */}
        <p className="text-sm text-text font-semibold line-clamp-2 break-words" data-testid="rescue-row-where">
          {items}
          {items && (hasDistance || where) ? " · " : null}
          <span className="font-normal text-fg-muted">
            {hasDistance ? (
              <span data-testid="rescue-row-distance">
                {/* A km figure is LTR inside RTL text, or "2.4" renders reversed. */}
                <bdi dir="ltr">{offer.distance_km}</bdi> {t("row.km")}
                {minutes !== null ? ` · ${t("row.walk", { minutes })}` : null}
              </span>
            ) : (
              where
            )}
          </span>
        </p>
        <p className="text-sm text-fg-muted mt-1" data-testid="rescue-row-pickup">
          {t("row.pickup_label")}{" "}
          {from && (
            <bdi dir="ltr" className="font-semibold text-text numeric">
              {from}
            </bdi>
          )}
          {until && <> {t("row.until", { time: until })}</>}
        </p>
        <div className="flex items-baseline gap-2 mt-2">
          {rating && (
            <span className="flex items-center gap-1 text-sm text-text" data-testid="rescue-row-rating">
              <Star aria-hidden="true" size={14} weight="fill" className="text-gold-deep self-center" />
              <bdi dir="ltr" className="numeric">{rating}</bdi>
            </span>
          )}
          {price !== null && (
            <span className="ms-auto flex items-baseline gap-1.5">
              {worth !== null && (
                // aria-hidden: read aloud as two bare prices it says nothing
                // useful; the price actually paid is the one announced.
                <StruckPrice className="text-xs numeric" testId="rescue-row-worth">
                  {t("row.price", { price: worth })}
                </StruckPrice>
              )}
              <span
                dir="ltr"
                aria-hidden={worth !== null ? "true" : undefined}
                className="font-english italic font-semibold text-lg text-primary numeric"
                data-testid="rescue-row-price"
              >
                {t("row.price", { price })}
              </span>
              {/* MEH-3823: a screen reader hears «שווי 45 ₪, משלמים 15 ₪», not
                  two bare prices. */}
              {worth !== null && (
                <span className="sr-only" data-testid="rescue-row-worth-sr">
                  {t("row.worth_and_price", { worth: t("row.price", { price: worth }), price: t("row.price", { price }) })}
                </span>
              )}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}
