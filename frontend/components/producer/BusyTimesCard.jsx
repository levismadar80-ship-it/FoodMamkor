// @ts-check
"use client";

/**
 * Module:   BusyTimesCard
 * Purpose:  MEH-4621 — «מתי מחפשים אתכם» on the insights page: page views (and
 *           contacts, when there are any) by day of the week over the last 30
 *           days, and one line naming the busiest day and 3-hour stretch, in
 *           Israel time. Hidden under 20 views (the backend sends null).
 * Does NOT: work out the numbers (backend services/busy_times.py) or compare
 *           with other businesses.
 * Related:  app/[locale]/producer/dashboard/insights/page.js (mount point).
 * History:  MEH-4621 (creation).
 */

import { z } from "zod";
import { useTranslations } from "next-intl";
import { Clock } from "@phosphor-icons/react";
import Heading from "@/components/ui/Heading";

const Day = z.object({
  weekday: z.number().int().min(0).max(6),
  views: z.number().int().min(0),
  contacts: z.number().int().min(0).catch(0),
});
const Busy = z
  .object({
    days: z.array(Day).length(7),
    top_weekday: z.number().int().min(0).max(6),
    top_from_hour: z.number().int().min(0).max(23),
    top_to_hour: z.number().int().min(1).max(24),
  })
  .nullable()
  .catch(null);

const hh = (/** @type {number} */ h) => `${String(h % 24).padStart(2, "0")}:00`;

/**
 * @param {{ busy?: unknown }} props
 */
export default function BusyTimesCard({ busy }) {
  const t = useTranslations("dashboard.producer.analytics.busy_times");
  const data = Busy.parse(busy ?? null);
  if (!data) return null;
  const max = Math.max(1, ...data.days.map((d) => d.views));
  const anyContacts = data.days.some((d) => d.contacts > 0);

  return (
    <section className="bg-surface border border-border rounded-lg p-5" data-testid="insights-busy-times">
      <Heading level={2} size={3} className="flex items-center gap-1.5 font-bold mb-1">
        <Clock size={18} aria-hidden="true" className="text-primary shrink-0" />
        {t("title")}
      </Heading>
      <p className="text-xs text-fg-muted mb-3">{t("intro")}</p>
      <p className="text-sm text-text mb-4" data-testid="insights-busy-times-top">
        {t("top", {
          day: t(`days_long.${data.top_weekday}`),
          from: hh(data.top_from_hour),
          to: hh(data.top_to_hour),
        })}
      </p>
      <ul className="grid grid-cols-7 gap-1.5 items-end" aria-label={t("chart_label")}>
        {data.days.map((d) => (
          <li key={d.weekday} className="flex flex-col items-center gap-1" data-testid={`insights-busy-day-${d.weekday}`}>
            <span className="text-2xs text-fg-muted tabular-nums" aria-hidden="true">{d.views}</span>
            <span className="w-full flex items-end h-20" aria-hidden="true">
              <span
                className={`w-full rounded-sm ${d.weekday === data.top_weekday ? "bg-primary" : "bg-primary/40"}`}
                style={{ height: `${Math.max(4, Math.round((d.views / max) * 100))}%` }}
              />
            </span>
            <span className="text-xs text-text" aria-hidden="true">{t(`days_short.${d.weekday}`)}</span>
            {anyContacts && (
              <span className="text-2xs text-fg-muted tabular-nums" aria-hidden="true" data-testid={`insights-busy-contacts-${d.weekday}`}>
                {t("contacts_short", { count: d.contacts })}
              </span>
            )}
            <span className="sr-only">
              {t("day_sr", { day: t(`days_long.${d.weekday}`), views: d.views, contacts: d.contacts })}
            </span>
          </li>
        ))}
      </ul>
      {anyContacts && <p className="text-xs text-fg-muted mt-3">{t("contacts_note")}</p>}
    </section>
  );
}
