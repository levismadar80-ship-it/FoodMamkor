// @ts-check
"use client";

import { useEffect, useState } from "react";
import { CaretLeft } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import * as Sentry from "@/lib/sentry-capture";
import { readFirstReviewsPage } from "@/lib/reviews-page";
import { excerptFromReviewsPage } from "@/lib/review-excerpt";
import { hebrewLang } from "@/lib/hebrew-lang";
import { keepNumbersWhole } from "@/lib/keep-numbers-whole";

/**
 * MEH-1048 (chunk 2) — one short review quote above the fold, linked to the
 * reviews section (#reviews).
 * MEH-4467 (Sapir 23/12): the business page dropped it (the rating is by the
 * name, the reviews have a tab); a rescue bag's page still shows it.
 *
 * Data: this eager-fetches page
 * 1 of the nested reviews endpoint (shared with ReviewsSection, MEH-3836) (≤10, newest-first) ONLY when the producer
 * has reviews — a zero-review producer makes no call at all. It shows the
 * most-recent review WITH non-empty body, falling through rating-only
 * reviews; if none in page 1 have text, it renders nothing (the header rating
 * pill still shows). No sorting, no schema change (over-engineering guard).
 *
 * Does NOT: fetch/paginate the full reviews section — that stays in
 * ReviewsSection (IO-lazy). Related: RescueOfferPage.jsx (mount point),
 * backend reviews.py:149 (endpoint, PAGE_SIZE=10).
 */
/**
 * MEH-3950 · MEH-4143: `initialExcerpt` is the quote the server picked with the
 * page ([slug]/page.js): a string, or null for "this business has no quote".
 * Either way the quote is in the first frame and nothing is read here. Only
 * when it is undefined (a page the server did not read reviews for, e.g. the
 * owner's preview by id) does the browser read page 1, as before. A server
 * answer is not re-read when reviewsCount changes: the slug page is cached
 * 60 s, so a new or removed review shows here within that minute.
 *
 * `href` (05/12/2026): the bag page links the quote to the business page's
 * reviews; on the business page it stays the in-page #reviews.
 *
 * @param {{ producerId: string | number, reviewsCount?: number, initialExcerpt?: string | null, href?: string }} props
 */
export default function ReviewExcerpt({ producerId, reviewsCount = 0, initialExcerpt = undefined, href = "#reviews" }) {
  const t = useTranslations();
  const fromServer = initialExcerpt !== undefined;
  const [fetched, setExcerpt] = useState(/** @type {string | null} */ (null));
  // A quote the caller holds is read from the prop each render, so a caller
  // that reads it again (the bag page after a cancel) is followed.
  const excerpt = fromServer ? initialExcerpt : fetched;

  useEffect(() => {
    // Guard: zero reviews → no fetch at all (Sapir condition a). The server
    // already answered → no fetch either.
    if (fromServer || !producerId || reviewsCount <= 0) return undefined;
    let alive = true;
    // MEH-3836: the same read the reviews list makes on this page, joined to
    // it (lib/reviews-page.js). It is not aborted on unmount, because the list
    // may still be waiting on it; `alive` drops the answer instead.
    readFirstReviewsPage(producerId)
      .then((data) => {
        if (alive) setExcerpt(excerptFromReviewsPage(data));
      })
      .catch((err) => {
        // Fail-open: no excerpt on error (the header rating pill still shows).
        // Reported once here, the list stays quiet (MEH-325 observability).
        if (alive) Sentry.captureException(err);
      });
    return () => {
      alive = false;
    };
  }, [producerId, reviewsCount, fromServer]);

  if (!excerpt) return null;
  // Another page's reviews go through the locale-aware Link; the in-page
  // #reviews anchor stays a plain <a>.
  const Anchor = href.startsWith("#") ? "a" : Link;

  // MEH-1334: the editorial pull-quote, quiet source footer.
  // MEH-2596: no frame and no quote mark, and the text is upright — Hebrew has
  // no italic, so `italic` only made the browser slant the letters. Display
  // face, 20px. 27/12/2026 (Sapir): the gold side bar went too (DESIGN.md
  // «Do's and Don'ts»); the face, the size and the source line mark the quote.
  // -mx-2 px-2 keeps the text on the column's edge and gives the hover tint room.
  // The #reviews anchor, self-hiding guards, and testids are unchanged.
  return (
    <Anchor
      href={href}
      className="mt-6 -mx-2 block rounded-md px-2 py-1 transition-colors hover:bg-primary/[0.03] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
      data-testid="review-excerpt"
    >
      <span className="block font-headline-md text-xl leading-normal text-text">
        {/* The quote text IS the link's accessible name so AT users hear the
            actual review; the nav purpose is an sr-only suffix instead of an
            aria-label (which would override — and hide — the quote). */}
        <span className="line-clamp-2" data-testid="review-excerpt-text" lang={hebrewLang(excerpt)}><bdi>{keepNumbersWhole(excerpt)}</bdi></span>
      </span>
      <span className="mt-2 flex items-center gap-1 text-xs text-fg-muted">
        {t("producer.detail.header.excerpt_footer")}
        <span aria-hidden="true">·</span>
        {t("producer.detail.header.excerpt_all")}
        {/* Forward chevron points LEFT in RTL (revision-1 #11) */}
        <CaretLeft size={12} aria-hidden="true" className="ltr:rotate-180" />
      </span>
      <span className="sr-only">{t("producer.detail.header.review_excerpt_aria")}</span>
    </Anchor>
  );
}
