// @ts-check
"use client";

/**
 * Module:   producer/dashboard/whats-new/page
 * Purpose:  «מה חדש במהמקור» — every line that had news for businesses, newest
 *           first (MEH-3200): the newest three open with a title and a link to
 *           the tool, the rest folded per month, by area. Opening it
 *           marks the newest release as seen, so the home card and the row's
 *           dot go away.
 * Does NOT: hold the text (messages/*.json dashboard.producer.whats_new) or
 *           the list (lib/whats-new.js).
 * Related:  components/producer/WhatsNewCard.jsx, WhatsNewRow.jsx (the two
 *           ways in, both on the dashboard home); lib/business-features.js
 *           DASHBOARD_SUBPAGES (its placement entry).
 *           components/producer/WhatsNewUpdates.jsx (the parts).
 * History:  MEH-3200 (creation); 23/12/2026 (top three + closed months).
 */

import { useEffect } from "react";
import { useLocale, useTranslations } from "next-intl";
import { MonthUpdates, UpdateBody, UpdateLinks } from "@/components/producer/WhatsNewUpdates";
import { markAllSeen } from "@/hooks/useWhatsNew";
import { formatDate } from "@/lib/format-date";
import { TOP_UPDATES, groupByMonth, updatesOf, visibleReleases } from "@/lib/whats-new";
import Heading from "@/components/ui/Heading";
import Box from "@/components/ui/Box";
import DashboardPage from "@/components/ui/DashboardPage";

export default function ProducerDashboardWhatsNewPage() {
  const t = useTranslations("dashboard.producer.whats_new");
  const tOwner = useTranslations("dashboard.producer");
  const locale = useLocale();
  const updates = updatesOf(visibleReleases());
  const months = groupByMonth(updates.slice(TOP_UPDATES));

  useEffect(() => {
    markAllSeen();
  }, []);

  return (
    <DashboardPage
      template="list"
      data-testid="whats-new-page"
      back={{ href: "/producer/dashboard", label: tOwner("back_to_dashboard") }}
      title={t("page_title")}
      description={t("page_subtitle")}
    >
      {updates.length === 0 ? (
        <p data-testid="whats-new-empty" className="text-sm text-fg-muted">{t("empty")}</p>
      ) : (
        <Box as="ol" tone="white" corner="card" role="list" className="px-4 divide-y divide-border list-none">
          {updates.slice(0, TOP_UPDATES).map((u, i) => (
            <li key={u.id} data-testid="whats-new-update" className="pt-4 pb-1.5">
              <p className="text-xs text-fg-muted mb-1">
                {formatDate(u.date, locale, "monthYear")}
                {i === 0 && (
                  <>
                    {" · "}
                    <span data-testid="whats-new-latest" className="text-primary font-semibold">{t("latest_label")}</span>
                  </>
                )}
              </p>
              <UpdateBody id={u.id} level={2} />
              <UpdateLinks links={u.links} />
            </li>
          ))}
        </Box>
      )}
      {months.length > 0 && (
        <section data-testid="whats-new-earlier" className="mt-8">
          <Heading level={2} size={3} className="mb-2">{t("earlier_heading")}</Heading>
          <Box tone="white" corner="card" className="px-4">
            {months.map((m) => <MonthUpdates key={m.month} group={m} />)}
          </Box>
        </section>
      )}
    </DashboardPage>
  );
}
