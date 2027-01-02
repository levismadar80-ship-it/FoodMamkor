// @ts-check
"use client";

/**
 * Google Maps rating on a business page — MEH-1490, made prominent by MEH-4050.
 *
 * Module:   GoogleRatingLine
 * Purpose:  Two views of ONE live Google rating, both fed by useGoogleRating:
 *             GoogleRatingChip (named) — a bordered pill under the header
 *               one-liner: «★★★★½ 4.5 · 610 ביקורות ב-Google Maps ‹».
 *             GoogleRatingLine (default) — a bordered card at the top of the
 *               #reviews area: title, the big number + stars, the count and a
 *               «לקריאה ב-Google Maps ‹» out-link.
 *           Both link out to the business's Google Maps profile, new tab.
 * Why:      until 30/11/2026 this was a muted sentence under the native review
 *           block, and Sapir could not see it on a phone. Her rule (30/11):
 *           ONE average at the top of the page, from the source with more
 *           reviews — ProducerHeader decides (googleLeads) and mounts the
 *           chip; the card in the reviews area always shows. Never one blended
 *           average (Google Hotels keeps sources apart; trivago, Booking lead
 *           with the external score when their own is thin).
 * ToS:      Google Maps Platform content is visually set apart from ours (its
 *           own border + white background), carries the unaltered words
 *           "Google Maps" right next to the numbers (LTR, nowrap), and is never
 *           persisted: it lives only in this tab's memory (lib/use-api.js), so
 *           the header and the card share one request instead of making two.
 * Cost:     each request is one billed Place Details (Enterprise) call. The
 *           header needs the number at load, so MEH-2581's scroll gate is gone;
 *           the caller still mounts only when producer.google_place_id is set,
 *           so an unmapped business makes zero requests.
 * Does NOT: render anything on a 204 (no place_id / < 10 Google reviews / API
 *           error / no server key) or on any error — no placeholder, no hole.
 *           The one placeholder is GoogleRatingChipSlot, an empty line the
 *           header holds while the request is out (useGoogleRatingState
 *           .pending), so the chip fills a slot instead of pushing the page
 *           (load jumps, 04/12). MEH-4452: the reviews-area card holds its
 *           place the same way (a hidden copy of the card while pending).
 */
import { PILL, PILL_OFF } from "@/components/ui/PillChoice";
import { surfaceLook } from "@/components/ui/surface-look";
import { useTranslations } from "next-intl";
import { Star, StarHalf } from "@phosphor-icons/react";

import Link from "@/components/ui/Link";
import Box from "@/components/ui/Box";
import { useApi } from "@/lib/use-api";
import { INERT_PRESENT } from "@/lib/inert-attr";

/** 200 with a rating → the payload; 204 (empty body) → null. */
const eligibleOnly = (body) => (body && typeof body.rating === "number" ? body : null);

/**
 * The live Google rating of one business, or null (loading / not eligible /
 * error). Header chip and reviews card call it together, and useApi sends
 * one request for both.
 * @param {string | null | undefined} producerId
 */
function useGoogleRating(producerId) {
  return useGoogleRatingState(producerId).rating;
}

/**
 * The same rating plus `pending`: true while the one request is still out.
 * Load jumps 04/12: the header reserves the chip's line while pending, so
 * the answer fills a slot that is already there instead of pushing the page.
 * @param {string | null | undefined} producerId
 * @returns {{ rating: { rating: number, user_rating_count: number, google_maps_uri: string } | null, pending: boolean }}
 */
export function useGoogleRatingState(producerId) {
  // A whole literal path + `enabled` (not a ternary), so the API-contract scan
  // sees this caller of GET /producers/{id}/google-rating (unwired-route-guard).
  const { data, error } = useApi(`/producers/${producerId}/google-rating`, {
    enabled: Boolean(producerId),
    transform: eligibleOnly,
    view: "google-rating",
  });
  return { rating: data ?? null, pending: Boolean(producerId) && data === undefined && !error };
}

/**
 * The chip's line while the rating is on its way: same top margin and the
 * chip's height (py-1.5 + text-sm line + border = 34px), empty and hidden
 * from assistive tech. Not a grey bar: an empty line reads as space.
 * @param {{ className?: string }} props
 */
export function GoogleRatingChipSlot({ className = "" }) {
  return <p className={`mt-2.5 h-[34px] ${className}`} aria-hidden="true" data-testid="google-rating-chip-slot" />;
}

/** Five stars, LTR like every rating on the site (MEH-1243), to the nearest half. */
function Stars({ rating, size }) {
  const halves = Math.round(Number(rating) * 2);
  return (
    <span dir="ltr" className="inline-flex shrink-0 items-center gap-px" aria-hidden="true" data-testid="google-rating-stars">
      {[0, 1, 2, 3, 4].map((i) => {
        const left = halves - i * 2;
        return (
          <span key={i} className="relative inline-flex">
            {/* Under a half star, a gold outline: the pale half looked cut off (as in StarRow). */}
            <Star
              size={size}
              weight={left === 1 ? "regular" : "fill"}
              className={left >= 1 ? "text-accent" : "text-border"}
            />
            {left === 1 && (
              <StarHalf size={size} weight="fill" className="absolute inset-0 text-accent" data-testid="google-rating-half-star" />
            )}
          </span>
        );
      })}
    </span>
  );
}

/** "Google Maps" exactly as Google requires: unaltered, untranslated, never wrapped. */
function GoogleMapsWord() {
  return (
    <span dir="ltr" className="whitespace-nowrap">
      Google Maps
    </span>
  );
}

/** The rating to one decimal, LTR so RTL cannot flip "4.5" (MEH-763). */
function RatingNumber({ rating, className }) {
  return (
    <span dir="ltr" className={`numeric ${className}`}>
      {Number(rating).toFixed(1)}
    </span>
  );
}

/**
 * Header pill — under ProducerHeader's one-liner.
 * @param {{ producerId: string, className?: string }} props
 */
export function GoogleRatingChip({ producerId, className = "" }) {
  const t = useTranslations("producer.detail.google_rating");
  const data = useGoogleRating(producerId);
  if (!data) return null;
  return (
    <p className={`mt-2.5 ${className}`}>
      <Link
        href={data.google_maps_uri}
        variant="muted"
        target="_blank"
        rel="noopener noreferrer nofollow"
        data-testid="google-rating-chip"
        className={`max-w-full flex-wrap gap-x-1.5 ${PILL} ${PILL_OFF}`}
      >
        <Stars rating={data.rating} size={14} />
        <RatingNumber rating={data.rating} className="font-bold text-text" />
        <span className="text-fg-muted">
          {/* On a phone the dot and the arrow go: they pushed the arrow alone to a second row. */}
          <span className="max-sm:hidden">· </span>
          {t.rich("chip_count", { count: data.user_rating_count, google: () => <GoogleMapsWord /> })}
        </span>
        <span className="font-semibold text-primary max-sm:hidden" aria-hidden="true">
          ‹
        </span>
      </Link>
    </p>
  );
}

/**
 * MEH-4452: the card's box while the request is out: the same lines at the
 * same heights, with no rating in them (no made-up number in the HTML).
 */
function GoogleRatingCardSlot() {
  return (
    <div
      className={`mb-6 px-4 py-3.5 invisible ${surfaceLook("line", "card")}`}
      aria-hidden="true"
      inert={INERT_PRESENT}
      data-testid="google-rating-card-slot"
    >
      <p className="text-sm">{"\u00a0"}</p>
      <p className="mt-1 h-[30px]" />
      <p className="mt-1.5 text-sm">{"\u00a0"}</p>
    </div>
  );
}

/** Reviews-area card — at the top of #reviews, above our own review block. */
export default function GoogleRatingLine({ producerId }) {
  const t = useTranslations("producer.detail.google_rating");
  const { rating: data, pending } = useGoogleRatingState(producerId);
  // MEH-4452: while the request is out the card's place is held, unseen, as
  // the header holds the chip's line; read after the paint, the card pushed
  // the reviews and everything under them down (~110px on a phone). A 204 or
  // an error closes the held place, as the chip's slot closes.
  if (!data) return pending ? <GoogleRatingCardSlot /> : null;
  return (
    <Box as="section" tone="white" corner="card"
      className="mb-6 px-4 py-3.5"
      data-testid="google-rating-card"
      aria-label={t("card_label")}
    >
      <p className="text-sm text-fg-muted">{t.rich("card_title", { google: () => <GoogleMapsWord /> })}</p>
      <p className="mt-1 flex items-center gap-2.5">
        <RatingNumber rating={data.rating} className="text-3xl font-bold leading-none text-text" />
        <Stars rating={data.rating} size={20} />
      </p>
      <p className="mt-1.5 text-sm text-fg-muted">
        {t("card_count", { count: data.user_rating_count })}{" "}·{" "}
        <Link
          href={data.google_maps_uri}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="font-semibold no-underline hover:underline focus-visible:underline"
        >
          {t.rich("card_cta", { google: () => <GoogleMapsWord /> })}
        </Link>
      </p>
    </Box>
  );
}
