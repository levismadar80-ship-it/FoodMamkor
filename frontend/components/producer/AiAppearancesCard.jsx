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
import { Sparkle, Info } from "@phosphor-icons/react";
import Tooltip from "@/components/ui/Tooltip";
import Heading from "@/components/ui/Heading";
import { numberFormat } from "@/lib/intl-cache";

// The backend's family for everything it could not name.
const OTHER = "Other";

const Count = z.number().int().nonnegative();
const Assistant = z.object({ name: z.string().max(40), shown: Count, opened: Count });
const Window = z.object({ shown: Count, opened: Count, assistants: z.array(Assistant).catch([]) });
const Payload = z.object({ last_7d: Window, last_30d: Window }).partial();

/**
 * @param {{ appearances?: unknown, period: string }} props
 */
export default function AiAppearancesCard({ appearances, period }) {
  const t = useTranslations("dashboard.producer.analytics.agent_appearances");
  const tInfo = useTranslations("common.info_tooltip");
  const tk = useTranslations("dashboard.producer.analytics.kpi");
  const ts = useTranslations("dashboard.producer.analytics.traffic_sources");
  const locale = useLocale();
  const parsed = Payload.safeParse(appearances);
  // A payload from before MEH-4610 has no key: show nothing new.
  if (!appearances || !parsed.success) return null;
  // Counting started with MEH-4610, so «הכל» shows 30 days and says so.
  const window = period === "last_7d" ? "last_7d" : "last_30d";
  const data = parsed.data[window] ?? { shown: 0, opened: 0, assistants: [] };
  const rows = data.assistants.filter((a) => a.shown > 0 || a.opened > 0);
  const max = Math.max(1, ...rows.map((a) => a.shown));
  const fmt = numberFormat(locale);

  return (
    <section className="bg-surface border border-border rounded-lg p-5" data-testid="insights-ai-appearances">
      <Heading level={2} size={3} className="flex items-center gap-1.5 font-bold mb-1">
        <Sparkle size={18} aria-hidden="true" className="text-primary shrink-0" />
        {t("title")}
        <Tooltip content={t("tooltip")}>
          <span className="inline-flex text-fg-muted">
            <Info size={16} aria-hidden="true" />
            <span className="sr-only">{tInfo("trigger_aria")}</span>
          </span>
        </Tooltip>
      </Heading>
      <p className="text-xs text-fg-muted mb-4" data-testid="insights-ai-appearances-window">
        {window === "last_7d" ? tk("window_7d") : ts("window_30d")}
      </p>
      {rows.length === 0 ? (
        <p className="text-sm text-fg-muted" data-testid="insights-ai-appearances-empty">
          {t("empty")}
        </p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 mb-4">
            <div className="rounded-md bg-background-alt p-3" data-testid="insights-ai-appearances-shown">
              <dt className="text-xs text-fg-muted">{t("shown")}</dt>
              <dd className="text-2xl font-bold tabular-nums text-text">{fmt.format(data.shown)}</dd>
            </div>
            <div className="rounded-md bg-background-alt p-3" data-testid="insights-ai-appearances-opened">
              <dt className="text-xs text-fg-muted">{t("opened")}</dt>
              <dd className="text-2xl font-bold tabular-nums text-text">{fmt.format(data.opened)}</dd>
            </div>
          </dl>
          <p className="text-xs font-medium text-fg-muted mb-2">{t("by_assistant")}</p>
          <ul className="space-y-2">
            {rows.map((a) => (
              <li key={a.name} data-testid={`insights-ai-appearances-row-${a.name}`}>
                <div className="flex items-baseline justify-between gap-3 text-sm text-text">
                  <span dir="auto">{a.name === OTHER ? t("other") : a.name}</span>
                  <span className="tabular-nums font-semibold">{fmt.format(a.shown)}</span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-background-alt" aria-hidden="true">
                  <div
                    className="h-1.5 rounded-full bg-primary"
                    style={{ width: `${Math.max(4, Math.round((a.shown / max) * 100))}%` }}
                  />
                </div>
                {a.opened > 0 && (
                  <p className="mt-1 text-xs text-fg-muted">{t("opened_count", { count: a.opened })}</p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
