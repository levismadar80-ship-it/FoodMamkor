// @ts-check
"use client";

/**
 * Module:   TrafficSourcesCard
 * Purpose:  MEH-4609 — «מאיפה הגיעו אליכם» on the insights page: unique views
 *           by where they came from, in three groups — what the site brought
 *           (search, other pages), what the owner brought (shared links, QR)
 *           and what came from outside (Google, chat assistants, WhatsApp and
 *           social, email, other sites, direct). Replaces ShareVisitsLine,
 *           whose one number is now the «קישורים ששיתפתם» row.
 * Does NOT: count anything (backend producer_insights.traffic_sources), or
 *           show a total: a visitor who came from two places in one day counts
 *           in both rows, so a sum would not match «צפיות בעמוד».
 * Related:  app/[locale]/producer/dashboard/insights/page.js (mount point) ·
 *           lib/traffic-source.js (how an outside visit is classified).
 * History:  MEH-4609 (creation).
 */

import { z } from "zod";
import { useLocale, useTranslations } from "next-intl";
import { Compass } from "@phosphor-icons/react";
import { numberFormat } from "@/lib/intl-cache";
import InsightCardFrame from "./InsightCardFrame";
import { surfaceLook } from "@/components/ui/surface-look";

// The groups and their rows, in the order the card shows them. A key the
// card does not know (a newer backend) is skipped, never shown raw.
const GROUPS = [
  { id: "site", keys: ["search", "site_pages"] },
  { id: "owner", keys: ["share", "qr"] },
  { id: "outside", keys: ["google", "ai", "social", "email", "other_site", "direct"] },
];

const Row = z.object({ key: z.string(), count: z.number().int().nonnegative() });
const Payload = z
  .object({ last_7d: z.array(Row).catch([]), last_30d: z.array(Row).catch([]) })
  .partial();

/**
 * @param {{ sources?: unknown, period: string }} props
 */
export default function TrafficSourcesCard({ sources, period }) {
  const t = useTranslations("dashboard.producer.analytics.traffic_sources");
  const tk = useTranslations("dashboard.producer.analytics.kpi");
  const locale = useLocale();
  const parsed = Payload.safeParse(sources);
  // A payload from before MEH-4609 has no key: show nothing new.
  if (!sources || !parsed.success) return null;
  // No all-time arm (raw views are kept 90 days), so «הכל» shows 30 days
  // and says so.
  const window = period === "last_7d" ? "last_7d" : "last_30d";
  const counts = new Map((parsed.data[window] ?? []).map((r) => [r.key, r.count]));
  const groups = GROUPS.map((g) => ({
    id: g.id,
    rows: g.keys.filter((k) => (counts.get(k) ?? 0) > 0).map((k) => ({ key: k, count: counts.get(k) ?? 0 })),
  })).filter((g) => g.rows.length > 0);
  const max = Math.max(1, ...groups.flatMap((g) => g.rows.map((r) => r.count)));
  const fmt = numberFormat(locale);

  return (
    <InsightCardFrame
      testId="insights-traffic-sources"
      icon={<Compass size={18} aria-hidden="true" className="text-primary shrink-0" />}
      title={t("title")}
      tooltip={t("tooltip")}
      windowLabel={window === "last_7d" ? tk("window_7d") : t("window_30d")}
    >
      {groups.length === 0 ? (
        <p className="text-sm text-fg-muted" data-testid="insights-traffic-sources-empty">
          {t("empty")}
        </p>
      ) : (
        <div className="space-y-4">
          {groups.map((g) => (
            <div key={g.id} data-testid={`insights-traffic-group-${g.id}`}>
              <p className="text-xs font-medium text-fg-muted mb-2">{t(`groups.${g.id}`)}</p>
              <ul className="space-y-2">
                {g.rows.map((r) => (
                  <li key={r.key} data-testid={`insights-traffic-row-${r.key}`}>
                    <div className="flex items-baseline justify-between gap-3 text-sm text-text">
                      <span>{t(`rows.${r.key}`)}</span>
                      <span className="tabular-nums font-semibold">{fmt.format(r.count)}</span>
                    </div>
                    <div className={`${surfaceLook("sand", "round", "none")} mt-1 h-1.5`} aria-hidden="true">
                      <div
                        className={`${surfaceLook("solid", "round")} h-1.5`}
                        style={{ width: `${Math.max(4, Math.round((r.count / max) * 100))}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </InsightCardFrame>
  );
}
