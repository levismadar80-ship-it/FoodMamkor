// @ts-check
"use client";

/**
 * Module:   InsightsNotYet
 * Purpose:  MEH-4467 — the insights that have nothing to show yet, together at
 *           the foot of the page: one line each, no box. A card that holds only
 *           a «not yet» sentence weighed as much as the numbers above it.
 * Does NOT: decide what is empty (each card's own `no…` check does), or show
 *           a card with data.
 * Related:  app/[locale]/producer/dashboard/insights/page.js (mount point) ·
 *           AiAppearancesCard · SearchTermsCard
 * History:  MEH-4467 (creation).
 */

import { useTranslations } from "next-intl";

/** @param {{ keys: ("agent_appearances" | "search_terms" | "coverage_requests")[] }} props */
export default function InsightsNotYet({ keys }) {
  const t = useTranslations("dashboard.producer.analytics");
  if (keys.length === 0) return null;
  return (
    <dl className="divide-y divide-border border-t border-border" data-testid="insights-not-yet">
      {keys.map((key) => (
        <div key={key} className="py-4" data-testid={`insights-not-yet-${key}`}>
          <dt className="text-sm font-medium text-text">{t(`${key}.title`)}</dt>
          <dd className="mt-1 text-sm text-fg-muted">{t(`${key}.empty`)}</dd>
        </div>
      ))}
    </dl>
  );
}
