// @ts-check
"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Heart } from "@phosphor-icons/react";
import api from "@/lib/api";
import { SkeletonTiles } from "@/components/Skeleton";
import { COLOR } from "@/lib/color-tokens";
import AdminRescueMetrics from "@/components/admin/AdminRescueMetrics";
import AdminSearchMisses from "@/components/admin/AdminSearchMisses";
import AdminAgentUsage from "@/components/admin/AdminAgentUsage";
import AdminLiquidity from "@/components/admin/AdminLiquidity";
import AdminSiteOrders from "@/components/admin/AdminSiteOrders";
import PageTitle from "@/components/ui/PageTitle";

export default function AdminAnalyticsPage() {
  const t = useTranslations("admin");
  const [data, setData] = useState(null);
  // MEH-996: a failed fetch used to leave `data` null forever → permanent
  // loading text with no error signal (MEH-977 class).
  const [loadError, setLoadError] = useState(false);
  useEffect(() => {
    api
      .get("/admin/analytics")
      .then((r) => setData(r.data))
      .catch(() => setLoadError(true));
  }, []);

  if (loadError) return <div className="text-muted">{t("common.error_loading")}</div>;
  if (!data) return <SkeletonTiles count={4} label={t("common.loading")} />;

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
      <div>
        <PageTitle kind="tool">{t("analytics.title")}</PageTitle>
        <p className="text-muted text-sm mt-1">{t("analytics.subtitle")}</p>
      </div>

      {/* MEH-4553: demand per business comes first — it is the number the rest of the page is for. */}
      <AdminLiquidity />

      {/* Refs MEH-2109 (20/12): «were there real orders through the site?» */}
      <AdminSiteOrders orders={data.site_orders} />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Monthly chart */}
        <div className="bg-surface border border-border rounded-md p-5">
          <h2 className="font-semibold mb-3">{t("analytics.monthly_growth")}</h2>
          <div className="flex gap-4 text-xs mb-2">
            <span className="flex items-center gap-1"><span className="inline-block w-3 h-0.5 bg-primary"></span>{t("analytics.legend_producers")}</span>
            <span className="flex items-center gap-1"><span className="inline-block w-3 border-t-2 border-dashed border-accent"></span>{t("analytics.legend_users")}</span>
          </div>
          <svg viewBox={`0 0 ${W} ${H + 20}`} className="w-full">
            <path d={path("producers")} fill="none" stroke={COLOR.primary} strokeWidth="2" />
            {/* MEH-2554: both series were #2e6853 — the legend promised two lines the
                eye could not tell apart. Users = accent + dashed, so the split
                does not rest on colour alone (WCAG 1.4.1). */}
            <path d={path("users")} fill="none" stroke={COLOR.accent} strokeWidth="2" strokeDasharray="5 4" />
            {months.map((m, i) => {
              const x = pad + i * stepX;
              return (
                <text key={m.month} x={x} y={H + 16} fontSize="10" textAnchor="middle" fill="rgb(var(--ink-muted))">
                  {m.month.slice(5)}
                </text>
              );
            })}
          </svg>
        </div>

        {/* Top categories */}
        <div className="bg-surface border border-border rounded-md p-5">
          <h2 className="font-semibold mb-3">{t("analytics.top_categories")}</h2>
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
                      className="bg-primary rounded-full h-2 transition-all"
                      style={{ width: `${(c.count / maxCat) * 100}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Top cities */}
        <div className="bg-surface border border-border rounded-md p-5">
          <h2 className="font-semibold mb-3">{t("analytics.top_cities")}</h2>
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
        </div>

        {/* Top producers */}
        <div className="bg-surface border border-border rounded-md p-5">
          <h2 className="font-semibold mb-3">{t("analytics.top_producers_favorites")}</h2>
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
        </div>
      </div>

      {/* MEH-4098: searches with no result, so missing words and businesses show. */}
      <AdminSearchMisses rows={data.search_misses || []} />

      {/* Refs MEH-2109 (07/12): AI assistants calling the site, before more is built for them. */}
      <AdminAgentUsage usage={data.agent_usage} />

      {/* MEH-3524: the rescue-bag pilot. Nothing while the pilot is off. */}
      <AdminRescueMetrics />

      {/* Heat map note */}
      <div className="bg-surface border border-border rounded-md p-5">
        <h2 id="admin-analytics-map-heading" className="font-semibold mb-3">{t("analytics.geographic")}</h2>
        <p className="text-sm text-muted mb-2">
          {t("analytics.map_count", { count: (data.map_points || []).length })}
        </p>
        {(data.map_points || []).length === 0 ? (
          <p className="text-sm text-muted">{t("analytics.no_data_display")}</p>
        ) : (
          <div
            // MEH-2708: a scrollable region must be reachable by keyboard
            // (axe scrollable-region-focusable).
            tabIndex={0}
            role="region"
            aria-labelledby="admin-analytics-map-heading"
            className="bg-accent/30 rounded-md p-4 text-xs grid grid-cols-2 md:grid-cols-3 gap-2 max-h-48 overflow-y-auto"
          >
            {(data.map_points || []).slice(0, 30).map((p) => (
              <div key={p.id} className="bg-surface rounded-lg p-2 border border-border">
                <p className="font-medium truncate">{p.name}</p>
                <p className="text-muted">{p.lat?.toFixed(3)}, {p.lng?.toFixed(3)}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
