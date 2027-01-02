// @ts-check
"use client";

/**
 * Module:   BusyTimesCard
 * Purpose:  MEH-4621 — «מתי מחפשים אתכם» on the insights page: page views (and
 *           contacts, when there are any) by day of the week over the last 4
 *           weeks, and one line naming the busiest day and 3-hour stretch, in
 *           Israel time. Hidden under 50 views (the backend sends null).
 * Does NOT: work out the numbers (backend services/busy_times.py) or compare
 *           with other businesses.
 * Related:  app/[locale]/producer/dashboard/insights/page.js (mount point).
 * History:  MEH-4621 (creation).
 */

import { surfaceLook } from "@/components/ui/surface-look";
import { z } from "zod";
import { useLocale, useTranslations } from "next-intl";
import { Clock } from "@phosphor-icons/react";
import Heading from "@/components/ui/Heading";
import Card from "@/components/ui/Card";
import { rangePair } from "@/lib/bidi";
import { dateTimeFormat } from "@/lib/intl-cache";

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

const hh = (/** @type {number} */ hour) => `${String(hour % 24).padStart(2, "0")}:00`;

// 4 January 2026 was a Sunday: weekday 0 (Postgres dow) + d days, in UTC.
const SUNDAY_UTC = Date.UTC(2026, 0, 4);
const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * The weekday's name from the browser's own calendar data, not a copy in
 * messages (messages-hygiene: the names already live elsewhere there).
 * @param {string} locale @param {number} weekday @param {"long" | "short" | "narrow"} style
 */
const weekdayName = (locale, weekday, style) =>
  dateTimeFormat(locale, { weekday: style, timeZone: "UTC" }).format(new Date(SUNDAY_UTC + weekday * DAY_MS));

/**
 * @param {{ busy?: unknown }} props
 */
export default function BusyTimesCard({ busy }) {
  const t = useTranslations("dashboard.producer.analytics.busy_times");
  const locale = useLocale();
  // Hebrew: «א׳»…«ש׳»; elsewhere «Sun»…«Sat» (one letter would repeat).
  const shortStyle = locale.startsWith("he") ? "narrow" : "short";
  const data = Busy.parse(busy ?? null);
  if (!data) return null;
  const max = Math.max(1, ...data.days.map((d) => d.views));
  const anyContacts = data.days.some((d) => d.contacts > 0);

  // A word joiner keeps «09:00–12:00» on one line on a phone (QA 20/12).
  const [from, to] = rangePair(hh(data.top_from_hour), `\u2060${hh(data.top_to_hour)}`);
  return (
    <Card as="section" padding="lg" data-testid="insights-busy-times">
      <Heading level={2} size={3} className="flex items-center gap-1.5 font-bold mb-1">
        <Clock size={18} aria-hidden="true" className="text-primary shrink-0" />
        {t("title")}
      </Heading>
      <p className="text-xs text-fg-muted mb-3">{t("intro")}</p>
      <p className="text-sm text-text mb-4" data-testid="insights-busy-times-top">
        {t("top", {
          day: weekdayName(locale, data.top_weekday, "long"),
          from,
          to,
        })}
      </p>
      <ul className="grid grid-cols-7 gap-1.5 items-start" aria-label={t("chart_label")}>
        {data.days.map((d) => (
          <li key={d.weekday} className="flex flex-col items-center gap-1" data-testid={`insights-busy-day-${d.weekday}`}>
            <span className="text-2xs text-fg-muted tabular-nums" aria-hidden="true">{d.views}</span>
            <span className="w-full flex items-end h-20" aria-hidden="true">
              <span
                className={`w-full ${surfaceLook("solid", "field")} ${d.weekday === data.top_weekday ? "" : "opacity-40"}`}
                style={{ height: `${Math.max(4, Math.round((d.views / max) * 100))}%` }}
              />
            </span>
            <span className="text-xs text-text" aria-hidden="true">{weekdayName(locale, d.weekday, shortStyle)}</span>
            {anyContacts && (
              <span className="text-2xs text-fg-muted tabular-nums text-center leading-tight" aria-hidden="true" data-testid={`insights-busy-contacts-${d.weekday}`}>
                {t("contacts_short", { count: d.contacts })}
              </span>
            )}
            <span className="sr-only">
              {t("day_sr", { day: weekdayName(locale, d.weekday, "long"), views: d.views, contacts: d.contacts })}
            </span>
          </li>
        ))}
      </ul>
      {anyContacts && <p className="text-xs text-fg-muted mt-3">{t("contacts_note")}</p>}
    </Card>
  );
}
