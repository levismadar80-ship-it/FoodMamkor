// @ts-check
"use client";

import { useState } from "react";
import { Link, useRouter } from "@/i18n/navigation";
import Image from "next/image";
import { useTranslations } from "next-intl";
// MEH-3076: the category name follows the locale (category_names.<slug>).
import { categoryLabel } from "@/lib/category-label";
import { producerCardTagline } from "@/lib/producer-card-tagline";
import { CaretRight } from "@phosphor-icons/react";
import { BrandSeedGlyph } from "@/components/icons/BrandSeedGlyph";
import { optimizeCloudinary } from "@/lib/cloudinary";
import { MAP_REFERRER } from "@/lib/map-view-state";
import { styleForProducer } from "@/lib/category-registry";
import { useUserLocation } from "@/lib/user-location";
import { haversineKm, approxKm } from "@/lib/distance";
import { producerPoints } from "@/lib/producer-points";
import RatingCompact from "@/components/ui/RatingCompact";
import Heading from "@/components/ui/Heading";
import { cardReviewCountOnly, hasCardRating } from "@/lib/rating-gate";
import {
  fulfillmentTags,
  FULFILLMENT_WASH_GREEN,
  FULFILLMENT_WASH_NEUTRAL,
  FULFILLMENT_ICON_PX,
} from "@/lib/fulfillment-tags";
import { COLOR } from "@/lib/color-tokens";
import { producerPath } from "@/lib/producer-path";
import { hebrewLang } from "@/lib/hebrew-lang";
import { keepNumbersWhole } from "@/lib/keep-numbers-whole";
import { catInk } from "@/lib/category-ink";

// MEH-1133: aspect at/above which a thumbnail source is treated as "logo-like"
// (wide banner/logo) and letterboxed (object-contain) instead of cropped
// (object-cover). 2.0 (≥2:1) catches wide logos while leaving normal landscape
// food photos (≤16:9 ≈ 1.78) filling the box as before.
const LOGO_ASPECT_MIN = 2;

// MEH-1243 (🔒 Pin-Echo): the selected card washes its background with 6% of the
// category color. Hex → rgba so any 6-digit CATEGORY_STYLES color works; falls
// back to brand green for a malformed value.
function categoryTint(hex, alpha) {
  const h = String(hex || "").replace("#", "");
  if (h.length !== 6) return `rgba(46, 104, 83, ${alpha})`;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Module:   MapProducerCard
 * Purpose:  /map list "selection card" — image · name · rating-if-exists · meta
 *           line, plus ONE end-corner chevron as the only navigation affordance.
 *           Card = select (pin-sync), page = act.
 * Does NOT: hold a contact CTA / "full profile" link / verified seal — those
 *           live in MobileSheetSelectedCard + /producer (MEH-1243).
 *           MEH-2046 AMENDMENT — the MEH-1243 lock is narrowed, not lifted: the
 *           card now carries a fulfillment TAG BLOCK (delivery / pickup / both /
 *           neither). The rest of the lock stands — still no CTA, no seal, no
 *           second link. Rationale (ticket decision 6): information a user
 *           FILTERS by has to be visible on the list item, or the filter's
 *           effect is invisible; Google Maps labels delivery/takeout on
 *           listings for the same reason. Tags only — if a future change wants
 *           a CTA or a seal here, that is a fresh decision, not this precedent.
 * Related:  frontend/app/[locale]/map/components/MapCardList.jsx (useMapSync,
 *           active/hover wiring); frontend/lib/map-categories.js (CATEGORY_STYLES).
 * History:  MEH-826 (client distance); MEH-1133 (logo letterbox); MEH-1178
 *           (uniform template); MEH-1210 (price removed); MEH-1211 (broken-img
 *           fallback); MEH-1243 (Direction B + 🔒 Pin-Echo redesign).
 *
 * @param {{ producer: import("@/types/entities").ProducerSummary, active?: boolean, onClick?: (producer: import("@/types/entities").ProducerSummary) => void }} props
 */
export default function MapProducerCard({ producer, active, onClick }) {
  const t = useTranslations("map.producer_card");
  const tRoot = useTranslations();
  const router = useRouter();
  const p = producer;
  const imgSrc = optimizeCloudinary(p.images?.[0]);
  // MEH-1133: default to cover (SSR/first paint) and flip to contain only once
  // the loaded image proves logo-like.
  const [thumbIsWide, setThumbIsWide] = useState(false);
  // MEH-1211: fall back to the category-glyph placeholder when a present-but-dead
  // image URL fails to load (avoids the browser broken-glyph + alt overflow).
  const [imgError, setImgError] = useState(false);
  // MEH-1414: every map link carries `?from=map`. The producer page keys its
  // "חזרה למפה" link on it, and useProducerData.js already reads `?from=` as
  // the analytics referrer (ProducerCard.jsx does the same via `referrer`).
  const baseHref = `${producerPath(p)}?from=${MAP_REFERRER}`;
  const category = p.categories?.[0];
  const categoryName = category?.name ? categoryLabel(tRoot, category) : undefined;
  const tagline = producerCardTagline(p, categoryName);
  const metaLabel = tagline || categoryName;
  // MEH-798/MEH-1243: category color + Phosphor glyph drive the meta line + the
  // pin-echo selected state + the no-photo placeholder.
  const { color: categoryColor, textColor: categoryInk = categoryColor, icon: CategoryIcon } = styleForProducer(p);

  // MEH-1243 (🔒 rating): Google format ★ X.X (N), shown only at ≥3 reviews. Below
  // the threshold the row still reserves its height so every card is equal-height.
  // MEH-3071: the ≥3-reviews card rule lives in lib/rating-gate.js.
  const showRating = hasCardRating(p);
  // MEH-3080: 1–2 reviews → the count alone, as on the list card (ProducerCard).
  const reviewCountOnly = cardReviewCountOnly(p);

  // MEH-826: client-side distance — haversine(user GPS, producer lat/lng). GPS is
  // read from sessionStorage (useUserLocation); shows only for GPS users (null
  // otherwise). Mirrors ProducerCard.jsx.
  const userLoc = useUserLocation();
  // MEH-1243 (🔒 §3): digits-first, no "ממך" suffix — rendered inside the
  // <bdi dir="ltr"> below, e.g. «כ-3 ק״מ». The unit follows the locale like
  // every other card (MEH-1301, producers.distance_approx, MEH-3158). (MEH-1307 dropped the
  // "ממך" tail everywhere, so no per-call suffix flag is needed anymore.)
  // MEH-1938 chunk 3: distance to the CLOSEST point via producerPoints()
  // instead of Producer.lat/lng directly (mirrors ProducerCard.jsx). No
  // fallback to the columns since chunk 5a — no usable row, no distance.
  const points = producerPoints(p);
  const distanceKm =
    userLoc && points.length > 0
      ? approxKm(Math.min(...points.map((pt) => haversineKm(userLoc.lat, userLoc.lng, pt.lat, pt.lng))))
      : null;
  const distanceLabel = distanceKm != null ? tRoot("producers.distance_approx", { n: distanceKm }) : null;

  // MEH-1243 (Direction B): body tap SELECTS an unselected card (pin-sync,
  // MEH-1010 — two-way, via onClick) and NAVIGATES a card that is already
  // selected (second-tap, no dblclick handler). The end-corner chevron <Link>
  // is the always-visible, screen-reader nav path; the `a, button` guard lets it
  // (and any inner link) own its own click.
  const handleRootClick = (e) => {
    if (e.target.closest("a, button")) return;
    if (active) {
      router.push(baseHref);
    } else if (onClick) {
      onClick(p);
    }
  };

  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- bare-surface tap only; the chevron <Link> is the keyboard path to the page, and pin-sync select stays pointer-only, like hover
    <article
      onClick={handleRootClick}
      data-testid="map-card"
      className={[
        // min-h + fixed rows = the uniform-template equal-height guarantee.
        "flex gap-3 bg-surface border border-border rounded-md overflow-hidden transition-colors min-h-[112px] p-2",
        onClick || active ? "cursor-pointer" : "",
      ].join(" ")}
      // MEH-1243 (🔒 Pin-Echo): selected = 2px category-color border + 6% tint +
      // padding 8→7px, so the 1px→2px border swap keeps border+padding = 9px on
      // every side (border-box) → identical content box, zero layout jump.
      style={{
        ...(active && {
          borderWidth: "2px",
          borderColor: categoryColor,
          backgroundColor: categoryTint(categoryColor, 0.06),
          padding: "7px",
        }),
      }}
    >
      {/* Thumbnail — START (right in RTL, first child). #EAF3DE placeholder tile. */}
      <div
        className="shrink-0 self-stretch w-[88px] min-[1180px]:w-[88px] max-[1179px]:w-[72px] relative rounded overflow-hidden"
        style={{ backgroundColor: COLOR["green-50"] }}
        data-testid="map-thumb"
      >
        {imgSrc && !imgError ? (
          <Image
            src={imgSrc}
            alt={p.name || ""}
            fill
            sizes="(max-width: 1179px) 72px, 88px"
            // MEH-1133: a logo-like wide image letterboxes (object-contain) on the
            // #EAF3DE tile; a normal photo keeps object-cover (full bleed).
            onLoad={(e) => {
              const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
              if (w && h) setThumbIsWide(w / h >= LOGO_ASPECT_MIN);
            }}
            onError={() => setImgError(true)}
            className={thumbIsWide ? "object-contain" : "object-cover"}
          />
        ) : (
          // MEH-1243 (🔒 placeholder): category glyph at 70% of the pin color.
          <div className="w-full h-full flex items-center justify-center" aria-hidden="true">
            <CategoryIcon size={32} weight="regular" style={{ color: categoryColor, opacity: 0.7 }} />
          </div>
        )}
      </div>

      {/* Text content — center column. Three fixed-height rows → uniform cards. */}
      <div className="flex-1 min-w-0 flex flex-col justify-center gap-0.5">
        <Heading level={3} size={4} className="line-clamp-1" style={{ fontSize: "17px" }} lang={hebrewLang(p.name)}>
          {p.name}
        </Heading>

        {/* Meta line — short description or category first, distance
            LAST (flex-shrink-0, never truncates). MEH-1296: sits directly under
            the name, above the rating row. The distance <bdi> has no dir override
            so it auto-resolves to RTL and reads digits-first ("1.2 ק״מ"). 🔒 §3. */}
        <p className="text-sm leading-5 text-fg-muted flex items-center min-w-0" data-testid="map-meta-line">
          {metaLabel && (
            <span className="inline-flex items-center gap-1 min-w-0">
              <CategoryIcon size={14} weight="regular" aria-hidden="true" className="shrink-0 text-fg-muted" />
              <span dir="auto" className="truncate" data-testid={tagline ? "map-card-tagline" : undefined} lang={hebrewLang(metaLabel)}>{keepNumbersWhole(metaLabel)}</span>
            </span>
          )}
          {distanceLabel && (
            <span className="shrink-0 whitespace-nowrap">
              {metaLabel && <span className="mx-1" aria-hidden="true">·</span>}
              <bdi data-testid="map-distance-pill">{distanceLabel}</bdi>
            </span>
          )}
        </p>

        {/* Rating row — reserves its height ALWAYS; the rating at ≥3 reviews,
            the bare count at 1–2 (MEH-3080), nothing at 0 (uniform-height
            guarantee, 🔒 §5). MEH-1296: below the meta line. */}
        <div className="min-h-5 flex items-center" data-testid="map-rating-row">
          {showRating && (
            // 🔒 §7: ★ X.X (N), whole block dir="ltr" — the shared RatingCompact (MEH-3071).
            <RatingCompact avg={p.avg_rating} count={p.reviews_count} size="xs" data-testid="map-rating" />
          )}
          {/* MEH-3080: one or two reviews → how many, no star, no average, in
              the row's own height and the rating's text size (matches the
              list card). */}
          {reviewCountOnly > 0 && (
            <span className="whitespace-nowrap text-xs text-fg-muted" data-testid="map-review-count">
              {tRoot("producer.detail.header.review_count", { count: reviewCountOnly })}
            </span>
          )}
        </div>

        {/* MEH-2046: fulfillment tags — ALWAYS rendered, in all four states, so
            the uniform-height guarantee (🔒 §5) survives a fourth row. The
            labels wrap rather than truncate: at 390px a two-tag card still fits
            beside the 88px thumb and the 44px chevron, and a wrap is honest
            where an ellipsis would hide which service a business offers. */}
        <div className="flex flex-wrap items-center gap-1" data-testid="map-fulfillment">
          {fulfillmentTags(
            {
              delivers: !!p.delivers,
              offersPickup: !!p.offers_pickup,
              // MEH-2598: the server's answer, like the other two — it is
              // the ?on_site predicate's own result, so tag and filter agree.
              storeWithHours: !!p.sells_on_site,
              // MEH-2447: the owner's «בתיאום מראש» answer, only with a place.
              byArrangement: !!p.by_arrangement && p.has_physical_location !== false,
              // MEH-3977: sold only through other stores.
              partnerStores: Array.isArray(p.partner_stores) && p.partner_stores.length > 0,
              // MEH-4222: «משלוח לכל הארץ», same as the list card.
              nationwide: !!p.delivery_nationwide,
            },
            t,
          ).map((tag) => (
            <span
              key={tag.key}
              data-testid={`map-fulfillment-${tag.key}`}
              className={`inline-flex max-w-full items-center gap-1 rounded px-1.5 py-0.5 text-xs leading-4 ${
                tag.neutral ? FULFILLMENT_WASH_NEUTRAL : FULFILLMENT_WASH_GREEN
              }`}
            >
              {tag.Icon && (
                <tag.Icon
                  size={FULFILLMENT_ICON_PX}
                  weight="regular"
                  aria-hidden="true"
                  className="shrink-0"
                />
              )}
              {tag.label}
            </span>
          ))}
          {/* MEH-4222: «הזמנה במהמקור», the filter's own words, in the green
              wash and bold (Sapir 3/12: «אני רוצה שיזמינו באתר»). Not against
              ADR-042: every business can switch it on for free and it moves
              no ranking. */}
          {p.takes_site_orders && (
            <span
              data-testid="map-site-orders"
              className={`inline-flex max-w-full items-center gap-1 rounded px-1.5 py-0.5 text-xs leading-4 font-semibold ${FULFILLMENT_WASH_GREEN}`}
            >
              <BrandSeedGlyph size={FULFILLMENT_ICON_PX} aria-hidden="true" className="shrink-0" />
              {tRoot("filter_axes.site_orders.label")}
            </span>
          )}
        </div>
      </div>

      {/* End-corner chevron — the ONLY nav affordance. Full-height 44px column →
          ≥44×44 hit area (§V). MEH-938: CaretRight + rtl:rotate-180 = forward in he.
          MEH-1296: border-s hairline divider separates it from the text; softer
          CaretRight glyph. Recolors to the pin color when selected (🔒 §1). */}
      <Link
        href={baseHref}
        onClick={(e) => e.stopPropagation()}
        aria-label={t("full_profile")}
        data-testid="map-chevron"
        className={`shrink-0 self-stretch w-11 flex items-center justify-center rounded border-s border-border text-fg-muted hover:text-primary focus-visible:text-primary transition-colors focus-ring${active ? " cat-ink" : ""}`}
        style={active ? catInk(categoryInk) : undefined}
      >
        <CaretRight size={18} weight="regular" aria-hidden="true" className="rtl:rotate-180" />
      </Link>
    </article>
  );
}
