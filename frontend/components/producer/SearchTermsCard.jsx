// @ts-check
"use client";

/**
 * Module:   SearchTermsCard
 * Purpose:  MEH-4613 — «מה חיפשו כשמצאו אתכם» on the insights page: the site
 *           searches that showed the business this month, and for each one
 *           how many visitors then opened its page and contacted it. A term
 *           searched fewer than 5 times shows as «פחות מ-5», with no funnel.
 * Does NOT: count anything (lib/search-impressions.js and the `?st=` tag read
 *           by lib/contact-tracking.js; backend services/search_terms.py), or
 *           show Google searches, which the site never sees.
 * Related:  app/[locale]/producer/dashboard/insights/page.js (mount point) ·
 *           AiAppearancesCard (the card above it).
 * History:  MEH-4613 (creation).
 */

import { z } from "zod";
import { useLocale, useTranslations } from "next-intl";
import { MagnifyingGlass, Info } from "@phosphor-icons/react";
import Tooltip from "@/components/ui/Tooltip";
import Heading from "@/components/ui/Heading";
import { numberFormat } from "@/lib/intl-cache";

const Count = z.number().int().nonnegative();
const Term = z.union([
  z.object({ term: z.string().max(60), rare: z.literal(true) }),
  z.object({ term: z.string().max(60), shown: Count, clicked: Count, contacted: Count }),
]);
const Month = z.array(Term).catch([]);
const Payload = z.object({ this_month: Month, last_month: Month }).partial();

/**
 * @param {{ terms?: unknown }} props
 */
export default function SearchTermsCard({ terms }) {
  const t = useTranslations("dashboard.producer.analytics.search_terms");
  const tInfo = useTranslations("common.info_tooltip");
  const locale = useLocale();
  const parsed = Payload.safeParse(terms);
  // A payload from before MEH-4613 has no key: show nothing new.
  if (!terms || !parsed.success) return null;
  const thisMonth = parsed.data.this_month ?? [];
  const lastMonth = parsed.data.last_month ?? [];
  // Early in a month the list is short: show last month until this one has a term.
  const useLast = thisMonth.length === 0 && lastMonth.length > 0;
  const rows = useLast ? lastMonth : thisMonth;
  const fmt = numberFormat(locale);

  return (
    <section className="bg-surface border border-border rounded-lg p-5" data-testid="insights-search-terms">
      <Heading level={2} size={3} className="flex items-center gap-1.5 font-bold mb-1">
        <MagnifyingGlass size={18} aria-hidden="true" className="text-primary shrink-0" />
        {t("title")}
        <Tooltip content={t("tooltip")}>
          <span className="inline-flex text-fg-muted">
            <Info size={16} aria-hidden="true" />
            <span className="sr-only">{tInfo("trigger_aria")}</span>
          </span>
        </Tooltip>
      </Heading>
      <p className="text-xs text-fg-muted mb-4" data-testid="insights-search-terms-window">
        {useLast ? t("last_month") : t("this_month")}
      </p>
      {rows.length === 0 ? (
        <p className="text-sm text-fg-muted" data-testid="insights-search-terms-empty">
          {t("empty")}
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((r) => (
            <li key={r.term} className="py-2 first:pt-0 last:pb-0" data-testid="insights-search-terms-row">
              <p className="text-sm font-semibold text-text" dir="auto">{r.term}</p>
              {"rare" in r ? (
                <p className="text-xs text-fg-muted" data-testid="insights-search-terms-rare">
                  {t("rare")}
                </p>
              ) : (
                <p className="text-xs text-fg-muted tabular-nums" data-testid="insights-search-terms-funnel">
                  {t("funnel", {
                    shown: fmt.format(r.shown),
                    clicked: fmt.format(r.clicked),
                    contacted: fmt.format(r.contacted),
                  })}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
