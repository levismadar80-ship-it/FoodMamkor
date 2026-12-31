// @ts-check
"use client";
/**
 * Module:   RescueRatings
 * Purpose:  How buyers rated this business's bags: the average, how many gave
 *           each number of stars, what they ticked as in the bag, and the latest texts on it.
 * Does NOT: name a buyer or show a single rating; the server sends sums and
 *           texts only, of ratings whose buyer was told that the business sees them. No
 *           ratings yet: nothing is shown.
 * Related:  backend GET /producers/me/rescue/ratings · components/rescue/RescueReview.jsx
 * History:  MEH-4467 (creation)
 */
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import api from "@/lib/api";
import { cardReviewCountOnly, hasCardRating } from "@/lib/rating-gate";
import { RESCUE_CARD } from "@/components/dashboard/RescueTodayCard";
import Heading from "@/components/ui/Heading";
import ListLoadError from "@/components/ui/ListLoadError";
import RatingCompact from "@/components/ui/RatingCompact";
import RatingDistribution from "@/components/ui/RatingDistribution";

/** @typedef {{ count: number, average?: number | null, counts: Record<string, number>, contents: Record<string, number>, written?: string[] }} BagRatings */

export default function RescueRatings() {
  const t = useTranslations("rescue");
  const [ratings, setRatings] = useState(/** @type {BagRatings | null} */ (null));
  const [failed, setFailed] = useState(false);

  // guard-ok: a failed read shows ListLoadError with a retry
  const load = useCallback(() => api
    .get("/producers/me/rescue/ratings")
    .then((r) => {
      setRatings(r.data);
      setFailed(false);
    })
    .catch(() => setFailed(true)), []);
  useEffect(() => {
    load();
  }, [load]);

  if (failed) {
    return <ListLoadError message={t("dashboard.ratings.load_failed")} onRetry={load} testId="rescue-ratings-error" className="py-2" />;
  }
  if (!ratings?.count) return null;
  const rated = { reviews_count: ratings.count, avg_rating: ratings.average };
  const few = cardReviewCountOnly(rated);
  const contents = Object.entries(ratings.contents);
  const written = ratings.written ?? [];
  return (
    <section className={`${RESCUE_CARD} space-y-3`} data-testid="rescue-ratings">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <Heading level={2} size={3}>{t("dashboard.ratings.title")}</Heading>
        {/* The average only from three ratings, as everywhere on the site. */}
        {hasCardRating(rated) && (
          <RatingCompact avg={ratings.average ?? 0} count={ratings.count} data-testid="rescue-ratings-average" />
        )}
        {few > 0 && <p className="text-sm text-fg-muted" data-testid="rescue-ratings-few">{t("dashboard.ratings.count", { count: few })}</p>}
      </div>
      <RatingDistribution
        counts={ratings.counts}
        total={ratings.count}
        rowLabel={(n, count) => `${t("review.star", { n })} · ${t("dashboard.ratings.count", { count })}`}
      />
      {contents.length > 0 && (
        <p className="text-sm text-text" data-testid="rescue-ratings-contents">
          {t("dashboard.ratings.contents", {
            list: contents.map(([tag, count]) => `${t(`review.tag.${tag}`)} (${count})`).join(", "),
          })}
        </p>
      )}
      {written.length > 0 && (
        <div className="text-sm text-text" data-testid="rescue-ratings-written">
          <p>{t("dashboard.ratings.written")}</p>
          <ul className="list-disc ps-5">
            {written.map((text, i) => <li key={i} className="break-words"><bdi>{text}</bdi></li>)}
          </ul>
        </div>
      )}
      <p className="text-sm text-fg-muted">{t("dashboard.ratings.note")}</p>
    </section>
  );
}
