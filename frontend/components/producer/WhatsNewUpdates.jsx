// @ts-check
"use client";

/**
 * Module:   WhatsNewUpdates
 * Purpose:  The parts «מה חדש» is built from: a titled update (UpdateBody), the
 *           links to its tool (UpdateLinks) and one closed row per month with
 *           its lines grouped by area (MonthUpdates).
 * Does NOT: hold copy (messages dashboard.producer.whats_new), pick which
 *           updates show (lib/whats-new.js) or mark anything as seen.
 * Related:  app/[locale]/producer/dashboard/whats-new/page.js (the archive),
 *           components/producer/WhatsNewCard.jsx (the dashboard-home card),
 *           components/producer/OwnerGuidesCard.jsx (the same closed row).
 * History:  survey 23/12/2026 topic 8 (creation): the archive was one long run
 *           of bullets, 6,900px on a phone, with no way to the tools.
 */

import { useLocale, useTranslations } from "next-intl";
import { CaretDown } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import Heading from "@/components/ui/Heading";
import { formatDate } from "@/lib/format-date";
import { labelKey, UPDATE_LINKS, WHATS_NEW_AREAS } from "@/lib/whats-new";

// Areas named in a closed month's summary line; two fit one line at 390px.
const SUMMARY_AREAS = 2;

/** @param {{ id: string, level: 2 | 3 }} props one of the newest updates: its title (WhatsNew.test.jsx holds that it has one) and its line */
export function UpdateBody({ id, level }) {
  const t = useTranslations("dashboard.producer.whats_new");
  return (
    <>
      <Heading level={level} size={4} className="mb-0.5">{t(`titles.${id}`)}</Heading>
      <p className="text-sm text-text">{t(`releases.${id}`)}</p>
    </>
  );
}

/** @param {{ links: string[] }} props */
export function UpdateLinks({ links }) {
  const t = useTranslations("dashboard.producer");
  return (
    <div className="flex flex-wrap gap-x-5">
      {links.map((id) => (
        <Link
          key={id}
          href={UPDATE_LINKS[/** @type {keyof typeof UPDATE_LINKS} */ (id)]}
          className="min-h-touch inline-flex items-center text-sm font-semibold text-primary hover:underline focus-ring"
        >
          {t(labelKey("links", id))}
        </Link>
      ))}
    </div>
  );
}

/** @param {{ group: ReturnType<typeof import("@/lib/whats-new").groupByMonth>[number] }} props */
export function MonthUpdates({ group }) {
  const t = useTranslations("dashboard.producer");
  const locale = useLocale();
  const named = group.areas.slice(0, SUMMARY_AREAS).map((g) => t(labelKey("areas", g.area))).join(", ");
  const summaryKey = group.areas.length > SUMMARY_AREAS ? "month_more" : "month_all";
  return (
    <details data-testid="whats-new-month" className="group border-t border-border first:border-t-0">
      <summary className="flex items-center justify-between gap-3 py-3 min-h-touch cursor-pointer list-none [&::-webkit-details-marker]:hidden focus-ring">
        <span className="min-w-0">
          <span className="block font-semibold text-text">{formatDate(group.date, locale, "monthYear")}</span>
          <span className="block text-sm text-fg-muted">{t(`whats_new.${summaryKey}`, { count: group.count, areas: named })}</span>
        </span>
        <CaretDown size={18} className="shrink-0 text-primary transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      {group.areas.map(({ area, updates }) => (
        <section key={area} data-testid={`whats-new-area-${area}`} className="pb-4">
          <div className="flex flex-wrap items-center justify-between gap-x-4">
            <Heading level={3} size={4}>{t(labelKey("areas", area))}</Heading>
            <UpdateLinks links={WHATS_NEW_AREAS[area]} />
          </div>
          <ul className="space-y-1.5 text-sm text-text list-disc ps-5">
            {updates.map((u) => (
              <li key={u.id}>{t(`whats_new.releases.${u.id}`)}</li>
            ))}
          </ul>
        </section>
      ))}
    </details>
  );
}
