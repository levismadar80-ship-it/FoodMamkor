// @ts-check
"use client";

/**
 * Module:   AiAppearancesCard
 * Purpose:  MEH-4610 — «עוזרי AI הציגו אתכם» on the insights page: how often
 *           an AI assistant (ChatGPT, Claude…) showed the business in its
 *           search results on the site's MCP server, and how often it opened
 *           the full card, with one row per assistant.
 * Does NOT: count anything (backend agent_usage.record_producers, read by
 *           producer_insights.agent_appearances), or count Google: a visit
 *           that came from an assistant's link is the «עוזרי AI» row of
 *           TrafficSourcesCard.
 * Related:  app/[locale]/producer/dashboard/insights/page.js (mount point) ·
 *           TrafficSourcesCard (the card above it).
 * History:  MEH-4610 (creation).
 */

import { z } from "zod";
import { useLocale, useTranslations } from "next-intl";
import { Sparkle } from "@phosphor-icons/react";
import { numberFormat } from "@/lib/intl-cache";
import InsightCardFrame from "./InsightCardFrame";
import Box from "@/components/ui/Box";
import { surfaceLook } from "@/components/ui/surface-look";

// The backend's family for everything it could not name.
const OTHER = "Other";

const Count = z.number().int().nonnegative();
const Assistant = z.object({ name: z.string().max(40), shown: Count, opened: Count });
const Window = z.object({ shown: Count, opened: Count, assistants: z.array(Assistant).catch([]) });
const Payload = z.object({ last_7d: Window, last_30d: Window }).partial();

/** @param {z.infer<typeof Payload>} data @param {string} period */
function windowOf(data, period) {
  // Counting started with MEH-4610, so «הכל» shows 30 days and says so.
  const window = period === "last_7d" ? "last_7d" : "last_30d";
  const counts = data[window] ?? { shown: 0, opened: 0, assistants: [] };
  return { window, counts, rows: counts.assistants.filter((a) => a.shown > 0 || a.opened > 0) };
}

/**
 * MEH-4467: known and with nothing in either window, so the page lists it in
 * InsightsNotYet instead of drawing a card. Both, because the line there says
 * «עוד לא הופעתם»: a quiet week after a busy month is a card with zeros. An
 * older payload is not «empty»: it is not shown at all.
 * @param {unknown} appearances
 */
export function noAiAppearances(appearances) {
  const parsed = Payload.safeParse(appearances);
  return Boolean(appearances) && parsed.success && ["last_7d", "last_30d"].every((w) => windowOf(parsed.data, w).rows.length === 0);
}

/**
 * @param {{ appearances?: unknown, period: string }} props
 */
export default function AiAppearancesCard({ appearances, period }) {
  const t = useTranslations("dashboard.producer.analytics.agent_appearances");
  const tk = useTranslations("dashboard.producer.analytics.kpi");
  const ts = useTranslations("dashboard.producer.analytics.traffic_sources");
  const locale = useLocale();
  const parsed = Payload.safeParse(appearances);
  // A payload from before MEH-4610 has no key: show nothing new.
  if (!appearances || !parsed.success) return null;
  const { window, counts: data, rows } = windowOf(parsed.data, period);
  if (noAiAppearances(appearances)) return null;
  const max = Math.max(1, ...rows.map((a) => a.shown));
  const fmt = numberFormat(locale);

  return (
    <InsightCardFrame
      testId="insights-ai-appearances"
      icon={<Sparkle size={18} aria-hidden="true" className="text-primary shrink-0" />}
      title={t("title")}
      tooltip={t("tooltip")}
      windowLabel={window === "last_7d" ? tk("window_7d") : ts("window_30d")}
    >
      <dl className={`grid grid-cols-2 gap-x-3 ${rows.length > 0 ? "mb-4" : ""}`}>
        <Box tone="sand" bare className="p-3 grid grid-rows-subgrid row-span-2 gap-y-0" data-testid="insights-ai-appearances-shown">
          <dt className="text-xs text-fg-muted">{t("shown")}</dt>
          <dd className="text-2xl font-bold tabular-nums text-text">{fmt.format(data.shown)}</dd>
        </Box>
        <Box tone="sand" bare className="p-3 grid grid-rows-subgrid row-span-2 gap-y-0" data-testid="insights-ai-appearances-opened">
          <dt className="text-xs text-fg-muted">{t("opened")}</dt>
          <dd className="text-2xl font-bold tabular-nums text-text">{fmt.format(data.opened)}</dd>
        </Box>
      </dl>
      {rows.length > 0 && <p className="text-xs font-medium text-fg-muted mb-2">{t("by_assistant")}</p>}
      <ul className="space-y-2">
        {rows.map((a) => (
          <li key={a.name} data-testid={`insights-ai-appearances-row-${a.name}`}>
            <div className="flex items-baseline justify-between gap-3 text-sm text-text">
              <span dir="auto">{a.name === OTHER ? t("other") : a.name}</span>
              <span className="tabular-nums font-semibold">{fmt.format(a.shown)}</span>
            </div>
            <div className={`${surfaceLook("sand", "round", "none")} mt-1 h-1.5`} aria-hidden="true">
              <div
                className={`${surfaceLook("solid", "round")} h-1.5`}
                style={{ width: `${Math.max(4, Math.round((a.shown / max) * 100))}%` }}
              />
            </div>
            {a.opened > 0 && (
              <p className="mt-1 text-xs text-fg-muted">{t("opened_count", { count: a.opened })}</p>
            )}
          </li>
        ))}
      </ul>
    </InsightCardFrame>
  );
}
