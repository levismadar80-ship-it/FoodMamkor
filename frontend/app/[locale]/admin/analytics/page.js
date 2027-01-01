// @ts-check
"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Heart } from "@phosphor-icons/react";
import api from "@/lib/api";
import { SkeletonTiles } from "@/components/Skeleton";
import AdminRescueMetrics from "@/components/admin/AdminRescueMetrics";
import AdminSearchMisses from "@/components/admin/AdminSearchMisses";
import AdminAssistantMisses from "@/components/admin/AdminAssistantMisses";
import AdminAgentUsage from "@/components/admin/AdminAgentUsage";
import AdminLiquidity from "@/components/admin/AdminLiquidity";
import AdminProductDiscounts from "@/components/admin/AdminProductDiscounts";
import AdminSiteOrders from "@/components/admin/AdminSiteOrders";
import AdminLoadError from "@/components/admin/AdminLoadError";
import PageTitle from "@/components/ui/PageTitle";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";

export default function AdminAnalyticsPage() {
  const t = useTranslations("admin");
  const [data, setData] = useState(null);
  const [liquidity, setLiquidity] = useState(null);
  const [liquidityError, setLiquidityError] = useState(false);
  // MEH-996: a failed fetch used to leave `data` null forever → permanent
  // loading text with no error signal (MEH-977 class).
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const loadLiquidity = useCallback(
    () =>
      api
        .get("/admin/analytics/liquidity")
        .then((r) => {
          setLiquidity(r.data);
          setLiquidityError(false);
        })
        .catch(() => setLiquidityError(true)),
    [],
  );
  useEffect(() => {
    // One paint for both answers: the per-business table sits on top and its
    // height depends on how many businesses had visitors, so landing after the
    // rest it moved every card below it (CLS 0.122, 23/12). It may
    // fail alone: its card then says so.
    Promise.all([api.get("/admin/analytics"), loadLiquidity()])
      .then(([main]) => setData(main.data))
      .catch(() => setLoadError(true));
  }, [attempt, loadLiquidity]);

  const retry = () => {
    setLoadError(false);
    setAttempt((n) => n + 1);
  };

  // One header for every state, as on the admin home (MEH-4467).
  const header = (
    <div>
      <PageTitle kind="tool">{t("analytics.title")}</PageTitle>
      <p className="text-muted text-sm mt-1">{t("analytics.subtitle")}</p>
    </div>
  );
  if (loadError || !data) {
    return (
      <div className="space-y-6">
        {header}
        {loadError ? (
          <AdminLoadError message={t("analytics.load_error")} onRetry={retry} testId="admin-analytics-load-error" />
        ) : (
          <SkeletonTiles count={4} label={t("common.loading")} />
        )}
      </div>
    );
  }

  // Two stacked line series for monthly chart
  const months = data.monthly || [];
  const W = 520;
  const H = 140;
  const pad = 24;
  const innerW = W - pad * 2;
  const innerH = H - pad;
  const maxV = Math.max(1, ...months.map((m) => Math.max(m.producers, m.users)));
  const stepX = months.length > 1 ? innerW / (months.length - 1) : 0;
  const path = (key) =>
    months
      .map((m, i) => {
        const x = pad + i * stepX;
        const y = pad + innerH - (m[key] / maxV) * innerH;
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");

  // Bar chart for top categories
  const cats = data.by_category || [];
  // MEH-2554: a ranking of zeros is not a ranking — it read as ten businesses
  // "tied at 0". Rows with no favorites drop out; all-zero → the empty state.
  const topFavorited = (data.top_producers || []).filter((p) => p.favorites > 0);
  const maxCat = Math.max(1, ...cats.map((c) => c.count));

  return (
    <div className="space-y-6">
      {header}

      {/* MEH-4553: demand per business comes first — it is the number the rest of the page is for. */}
      <AdminLiquidity data={liquidityError ? null : liquidity} onRetry={loadLiquidity} />

      {/* Refs MEH-2109 (20/12): «were there real orders through the site?» */}
      <AdminSiteOrders orders={data.site_orders} />

      {/* Refs MEH-4896 (27/12): how many businesses use the discounts. */}
      <AdminProductDiscounts discounts={data.product_discounts} />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Monthly chart */}
        <Card padding="lg">
          <Heading level={2} size={4} className="mb-3">{t("analytics.monthly_growth")}</Heading>
          <div className="flex gap-4 text-xs mb-2">
            <span className="flex items-center gap-1"><span className="inline-block w-3 h-0.5 bg-primary"></span>{t("analytics.legend_producers")}</span>
            <span className="flex items-center gap-1"><span className="inline-block w-3 border-t-2 border-dashed border-accent"></span>{t("analytics.legend_users")}</span>
          </div>
          <svg viewBox={`0 0 ${W} ${H + 32}`} className="w-full">
            <path d={path("producers")} className="fill-none stroke-primary" strokeWidth="2" />
            {/* MEH-2554: both series were #2e6853 — the legend promised two lines the
                eye could not tell apart. Users = accent + dashed, so the split
                does not rest on colour alone (WCAG 1.4.1). */}
            <path d={path("users")} className="fill-none stroke-accent" strokeWidth="2" strokeDasharray="5 4" />
            {months.map((m, i) => {
              const x = pad + i * stepX;
              // The zero line is at H. The text is up to 20 units high, so its baseline
              // stands 26 under the line; at 16 the line ran through the months.
              return (
                <text key={m.month} x={x} y={H + 26} className="text-xl md:text-xs" textAnchor="middle" fill="rgb(var(--ink-muted))">
                  {m.month.slice(5)}
                </text>
              );
            })}
          </svg>
        </Card>

        {/* Top categories */}
        <Card padding="lg">
          <Heading level={2} size={4} className="mb-3">{t("analytics.top_categories")}</Heading>
          {cats.length === 0 ? (
            <p className="text-sm text-muted">{t("analytics.no_data")}</p>
          ) : (
            <ul className="space-y-2">
              {cats.map((c) => (
                <li key={c.name} className="text-sm">
                  <div className="flex justify-between mb-1">
                    <span>{c.name}</span>
                    <span className="text-muted">{c.count}</span>
                  </div>
                  <div className="bg-border rounded-full h-2">
                    <div
                      className="bg-primary rounded-full h-2 transition-[width]"
                      style={{ width: `${(c.count / maxCat) * 100}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Top cities */}
        <Card padding="lg">
          <Heading level={2} size={4} className="mb-3">{t("analytics.top_cities")}</Heading>
          {(data.by_city || []).length === 0 ? (
            <p className="text-sm text-muted">{t("analytics.no_data_display")}</p>
          ) : (
            <ol className="space-y-1.5 text-sm">
              {(data.by_city || []).map((c, i) => (
                <li key={c.city} className="flex justify-between border-b border-border pb-1.5">
                  <span><span className="text-muted">{i + 1}.</span> {c.city}</span>
                  <span className="text-muted">{c.count}</span>
                </li>
              ))}
            </ol>
          )}
        </Card>

        {/* Top producers */}
        <Card padding="lg">
          <Heading level={2} size={4} className="mb-3">{t("analytics.top_producers_favorites")}</Heading>
          {topFavorited.length === 0 ? (
            <p className="text-sm text-muted">{t("analytics.no_data_display")}</p>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {topFavorited.map((p) => (
                <li key={p.id} className="flex justify-between border-b border-border pb-1.5">
                  <span>{p.name}</span>
                  <span className="text-muted inline-flex items-center gap-1">
                    {p.favorites}
                    <Heart size={14} weight="fill" className="text-danger-500" aria-hidden="true" />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* MEH-4098: searches with no result, so missing words and businesses show. */}
      <AdminSearchMisses rows={data.search_misses || []} />

      {/* MEH-4821: what people asked the site assistant and it could not answer. */}
      <AdminAssistantMisses rows={data.assistant_misses || []} />

      {/* Refs MEH-2109 (07/12): AI assistants calling the site, before more is built for them. */}
      <AdminAgentUsage usage={data.agent_usage} />

      {/* MEH-3524: the rescue-bag pilot. Nothing while the pilot is off. */}
      <AdminRescueMetrics />

      {/* Refs MEH-2109 (20/12): the «פיזור גיאוגרפי» card is gone. It listed
          30 businesses with their lat/lng and told Sapir nothing; «ערים
          מובילות» above already shows where the businesses are. */}
    </div>
  );
}
