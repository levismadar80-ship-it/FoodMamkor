// @ts-check
"use client";

/**
 * Module:   BusinessRating
 * Purpose:  A business's rating beside its name on an offer's page: «★ X.X (N)»
 *           from 3 reviews, and only how many there are below that.
 * Does NOT: decide the thresholds (lib/rating-gate.js), or draw anything for a
 *           business with no reviews.
 * Related:  components/ui/RatingCompact.jsx
 * History:  MEH-4467 (taken out of the rescue bag page, MEH-3704)
 *
 * @param {{ business: { avg_rating?: number | null, reviews_count?: number } | null | undefined, testId: string, countClass?: string }} props
 */
import { useTranslations } from "next-intl";
import RatingCompact from "@/components/ui/RatingCompact";
import { cardReviewCountOnly, hasCardRating } from "@/lib/rating-gate";

export default function BusinessRating({ business, testId, countClass = "text-sm" }) {
  const t = useTranslations();
  if (hasCardRating(business)) {
    return <RatingCompact avg={business?.avg_rating ?? 0} count={business?.reviews_count ?? 0} size="xs" className="shrink-0" data-testid={`${testId}-rating`} />;
  }
  const count = cardReviewCountOnly(business);
  if (!count) return null;
  return <span className={`whitespace-nowrap ${countClass} text-fg-muted`} data-testid={`${testId}-review-count`}>{t("producer.detail.header.review_count", { count })}</span>;
}
