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
import { MagnifyingGlass } from "@phosphor-icons/react";
import { numberFormat } from "@/lib/intl-cache";
import InsightCardFrame from "./InsightCardFrame";
import { isDefaultLocale } from "@/i18n/languages";
import SmallTitle from "@/components/ui/SmallTitle";
import RowList from "@/components/ui/RowList";

const Count = z.number().int().nonnegative();
const Term = z.union([
  z.object({ term: z.string().max(60), rare: z.literal(true) }),
  z.object({ term: z.string().max(60), shown: Count, clicked: Count, contacted: Count }),
]);
const Month = z.array(Term).catch([]);
const Payload = z.object({ this_month: Month, last_month: Month }).partial();

/** MEH-4467: known and with no term this month or last (see InsightsNotYet).
 * @param {unknown} terms */
export function noSearchTerms(terms) {
  const parsed = Payload.safeParse(terms);
  return Boolean(terms) && parsed.success && !parsed.data.this_month?.length && !parsed.data.last_month?.length;
}

/**
 * @param {{ terms?: unknown }} props
 */
export default function SearchTermsCard({ terms }) {
  const t = useTranslations("dashboard.producer.analytics.search_terms");
  const locale = useLocale();
  const parsed = Payload.safeParse(terms);
  // A payload from before MEH-4613 has no key: show nothing new.
  if (!terms || !parsed.success) return null;
  const thisMonth = parsed.data.this_month ?? [];
  const lastMonth = parsed.data.last_month ?? [];
  // Early in a month the list is short: show last month until this one has a term.
  const useLast = thisMonth.length === 0 && lastMonth.length > 0;
  const rows = useLast ? lastMonth : thisMonth;
  if (rows.length === 0) return null;
  const fmt = numberFormat(locale);

  return (
    <InsightCardFrame
      testId="insights-search-terms"
      icon={<MagnifyingGlass size={18} aria-hidden="true" className="text-primary shrink-0" />}
      title={t("title")}
      tooltip={t("tooltip")}
      windowLabel={useLast ? t("last_month") : t("this_month")}
    >
      <RowList>
        {rows.map((r) => (
          <li key={r.term} className="py-2 first:pt-0 last:pb-0" data-testid="insights-search-terms-row">
            {/* A visitor typed it: up to 60 characters, maybe with no space (a
                pasted link). Breaks only where it cannot fit, so it stays
                inside the card at 390 (MEH-3200 placement audit). */}
            <SmallTitle className="[overflow-wrap:anywhere]" data-testid="insights-search-terms-term"><bdi>{r.term}</bdi></SmallTitle>
            {"rare" in r ? (
              <p className="text-xs text-fg-muted" data-testid="insights-search-terms-rare">
                {t("rare")}
              </p>
            ) : (
              <p className="text-xs text-fg-muted tabular-nums" data-testid="insights-search-terms-funnel">
                {t("funnel", {
                  // English ICU formats the plural count itself; Hebrew interpolates it.
                  shown: isDefaultLocale(locale) ? fmt.format(r.shown) : r.shown,
                  clicked: fmt.format(r.clicked),
                  contacted: fmt.format(r.contacted),
                })}
              </p>
            )}
          </li>
        ))}
      </RowList>
    </InsightCardFrame>
  );
}
