// @ts-check
"use client";

import { Link } from "@/i18n/navigation";
import { rescueOfferPath } from "@/lib/producer-path";
import { useTranslations } from "next-intl";
import { ShoppingBagOpen } from "@phosphor-icons/react";

import { cssUrl } from "@/lib/css-url";
import { optimizeCloudinary } from "@/lib/cloudinary";
import useImageLoads from "@/lib/use-image-loads";
import Avatar from "@/components/ui/Avatar";
import OfferListMedia from "@/components/ui/OfferListMedia";
import { israelTime, walkingMinutes } from "@/lib/rescue";
import RescueRowPrice from "@/components/rescue/RescueRowPrice";
import RatingCompact from "@/components/ui/RatingCompact";
import { cardReviewCountOnly, hasCardRating } from "@/lib/rating-gate";
import { useNow } from "@/lib/use-israel-today";
import { useCityLabel } from "@/lib/place-names-context";
import { keepNumbersWhole } from "@/lib/keep-numbers-whole";

// "עוד שעה" lights up when the pickup window opens within this many ms.
const SOON_MS = 3_600_000;

// The no-break space keeps the dot on the line it ends: a line never opens with one.
const DOT = "\u00A0· ";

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
 *           `lead` (24/12/2026): the first bag of /rescue opens with its photo
 *           large, above the row on a phone and beside it from md. Only with a
 *           photo; a bag without one keeps the ordinary row.
 * Purpose:  One rescue bag as a row in the events-list language (#3976):
 *           a pickup-time block on the start side with the green rule, then
 *           who, what is usually inside, how much is left, price against the
 *           declared worth, and the business photo on the end side.
 * Does NOT: reserve anything. The row is a link to the bag's own page
 *           (MEH-3586, the Too Good To Go pattern), which carries the details
 *           and the reserve button.
 * Related:  components/rescue/RescueList.jsx and RescueHomeModule.jsx (both
 *           render this), lib/rescue.js (every unit it formats)
 *           A single item (MEH-4421, item_name set) is headed by the item,
 *           with the business and the reason on the second line.
 * History:  MEH-2648 (creation) · rescue-home redesign (events-row language)
 *           · MEH-3586 (opens the bag page, was the business page)
 *           · MEH-3823 (contents on two lines; worth read aloud with the price)
 *
 * @param {{ offer: import("@/types/entities").RescueOffer, headingTag?: "h2" | "h3", lead?: boolean }} props
 */
export default function BagRow({ offer, headingTag = "h3", lead = false }) {
  const now = useNow(); // MEH-3987: never the clock in a component body
  const t = useTranslations("rescue");
  const cityLabel = useCityLabel();
  const tRoot = useTranslations();
  const producer = offer?.producer;
  // MEH-3894: a photo that fails to load shows the basket tile, not a grey box.
  // Called before the early return (rules of hooks).
  // MEH-4421: a single item shows its own photo first, then the business's.
  const photo = offer?.item_image_url || producer?.image_url;
  const image = useImageLoads(
    photo ? optimizeCloudinary(photo, lead ? { aspectRatio: "16:9", width: 900 } : { aspectRatio: "1:1", width: 160 }) : null,
  );
  const big = lead && Boolean(image);
  // MEH-4340 (Sapir 05/12): the business's logo beside its main photo, as
  // ProducerCard does (MEH-3894). A logo that fails to load is simply absent.
  const logo = useImageLoads(producer?.logo_url ? optimizeCloudinary(producer.logo_url, { width: 96 }) : null);
  if (!producer) return null;

  const from = israelTime(offer.pickup_start);
  const until = israelTime(offer.pickup_end);
  const soon = startsSoon(offer.pickup_start, now.getTime());
  const minutes = walkingMinutes(offer.distance_km);
  // MEH-4421: a single item is named by itself, with the business below it
  // and the reason it is free («הזמנה בוטלה») in place of a bag's contents.
  const itemName = typeof offer.item_name === "string" && offer.item_name ? offer.item_name : null;
  const reason = itemName && offer.reason ? t(`reason.${offer.reason}`) : null;
  const items = itemName
    ? [producer.name, reason].filter(Boolean).join(DOT)
    : (offer.typical_items || []).filter(Boolean).join(", ");
  const hasDistance = offer.distance_km !== null && offer.distance_km !== undefined;
  const where = producer.location_address || cityLabel(producer.location_city || producer.city) || "";

  // h3 under the home block's h2; h2 on /rescue, whose only heading is the h1.
  const Heading = headingTag;
  const thumbBg = image ? { backgroundImage: cssUrl(image) } : undefined;

  return (
    <Link
      href={rescueOfferPath(offer) || "/rescue"}
      data-testid="rescue-bag-row"
      className="relative grid grid-cols-[76px_minmax(0,1fr)_auto] md:grid-cols-[96px_minmax(0,1fr)_auto] border-b border-border transition hover:bg-surface-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      {big && (
        <div
          aria-hidden="true"
          data-testid="rescue-row-lead-photo"
          className="col-span-full aspect-[16/9] bg-cover bg-center bg-border md:hidden"
          style={thumbBg}
        />
      )}
      {/* Pickup rail — the events row's date rail, with the time as the numeral.
          Five figures are wider than a day number: at the events row's 64/88px
          «17:00» ran into the name (24/12/2026). */}
      <div
        className="py-3 sm:py-4 grid justify-items-start content-start gap-0.5"
        data-testid="rescue-row-pickup"
      >
        <span className="text-xs font-semibold text-fg-muted">{t("row.pickup_label")}</span>
        {from && (
          <span dir="ltr" className="font-headline-display font-bold text-xl md:text-2xl leading-none text-text numeric" data-testid="rescue-row-from">
            {from}
          </span>
        )}
        {until && (
          <span className="text-compact text-fg-muted mt-0.5">{t("row.until", { time: until })}</span>
        )}
        {soon && (
          <span className="text-compact font-bold text-primary" data-testid="rescue-row-soon">
            {t("row.soon")}
          </span>
        )}
      </div>

      <div className="py-3 ps-2 pe-3 sm:py-4 sm:ps-3 sm:pe-4 min-w-0">
        <Heading className="font-headline-md text-lg font-bold text-text leading-snug line-clamp-2 [overflow-wrap:anywhere]" data-testid="rescue-row-name">
          {itemName || producer.name}
        </Heading>
        {/* MEH-3823: two lines, not one — a single truncated line cut the
            contents mid-word («בער…»). */}
        <p className="text-sm text-fg-muted mt-1 line-clamp-2 break-words" data-testid="rescue-row-where">
          {keepNumbersWhole(items)}
          {items && (hasDistance || where) ? DOT : null}
          {hasDistance ? (
            <span data-testid="rescue-row-distance">
              {/* A km figure is LTR inside RTL text, or "2.4" renders reversed. */}
              <bdi dir="ltr">{offer.distance_km}</bdi> {t("row.km")}
              {minutes !== null ? `${DOT}${t("row.walk", { minutes })}` : null}
            </span>
          ) : (
            // A town is one name: «הוד השרון» never splits across the two lines; a
            // town longer than the column ends in «…» instead of overflowing.
            <span className="inline-block max-w-full truncate align-bottom">{keepNumbersWhole(where)}</span>
          )}
        </p>
        <div className="flex items-baseline gap-2 mt-2 flex-wrap">
          {/* The only gold on the row: the stock count is what makes someone hurry. */}
          <span className="text-xs font-bold text-gold-deep" data-testid="rescue-row-stock">
            {t("row.left_short", { count: offer.qty_left })}
          </span>
          {/* Sapir 05/12: the rating on the card, as Too Good To Go shows it.
              The listing cards' one format and rule (from 3 reviews). */}
          {hasCardRating(producer) && (
            <RatingCompact avg={producer.avg_rating} count={producer.reviews_count} size="xs" data-testid="rescue-row-rating" />
          )}
          {/* MEH-3080: one or two reviews → how many, no star, no average
              (the listing cards' rule, lib/rating-gate.js). */}
          {cardReviewCountOnly(producer) > 0 && (
            <span className="whitespace-nowrap text-xs text-fg-muted" data-testid="rescue-row-review-count">
              {tRoot("producer.detail.header.review_count", { count: cardReviewCountOnly(producer) })}
            </span>
          )}
          <RescueRowPrice
            offer={offer}
            testId="rescue-row"
            className="ms-auto md:ms-4"
            priceClass="font-headline-display font-bold text-text numeric"
          />
        </div>
      </div>

      {/* Decorative: the row is a link already named by the business. Never an
          empty box — no photo gets the basket tile, as events get a category tile. */}
      {/* MEH-4340: with a photo, the logo sits on its start-bottom corner (the
          corner facing the text); with no photo, the logo fills the tile in
          place of the basket, as ProducerCard shows a logo instead of the seed. */}
      <OfferListMedia variant="thumbnail"
        aria-hidden="true"
        data-testid="rescue-row-image"
        className={`bg-cover bg-center place-items-center ${big ? "hidden md:grid md:!w-[400px] md:!h-[225px]" : "grid"} ${image ? "bg-border" : logo ? "bg-surface border border-border" : "bg-green-50 text-primary"}`}
        style={thumbBg}
      >
        {image && logo && (
          <Avatar
            src={logo}
            size={28}
            fit="contain"
            tone="none"
            decorative
            data-testid="rescue-row-logo"
            className="absolute -bottom-2 -start-2 bg-surface ring-2 ring-background shadow-sm"
          />
        )}
        {!image && logo && (
          <Avatar src={logo} size={48} fit="contain" tone="none" decorative data-testid="rescue-row-logo" />
        )}
        {!image && !logo && <ShoppingBagOpen size={24} weight="regular" />}
      </OfferListMedia>
    </Link>
  );
}
