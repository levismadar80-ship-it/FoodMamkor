// @ts-check
"use client";

/**
 * Module:   AdminRescueMetrics
 * Purpose:  On /admin/analytics, the rescue-bag pilot's numbers for the last 30
 *           days: bags offered and reserved, no-shows, repeat buyers.
 * Touches:  GET /admin/rescue/metrics (rescue.py) — read-only.
 * Does NOT: show anything while the pilot is off: the route answers 404 then
 *           (require_rescue_enabled), and the block is left out rather than
 *           reporting an error for a feature that is not running.
 * States:   loading → nothing · pilot off (404) → nothing · failed → one line ·
 *           loaded → the tiles. A rate with no denominator shows «—», not 0%.
 * History:  MEH-3524 (created — the route had no screen).
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import ListLoadError from "@/components/ui/ListLoadError";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import { PilotMetricsAdminRescueMetricsGetResponse as MetricsSchema } from "@/lib/generated/api.zod";
import StatNumber from "@/components/ui/StatNumber";

const WINDOW_DAYS = 30;
const PERCENT = 100;

/** @param {number | null | undefined} fraction */
function percent(fraction) {
  if (typeof fraction !== "number") return "—";
  const whole = Math.round(fraction * PERCENT);
  // A rate above zero that rounds to 0 is not «none».
  return whole === 0 && fraction > 0 ? "<1%" : `${whole}%`;
}

/** @param {any} m */
function tiles(m) {
  return [
    ["offers", m.offers_total],
    ["bags_offered", m.bags_offered],
    ["bags_reserved", m.bags_reserved],
    ["sell_through", percent(m.sell_through)],
    ["no_show_rate", percent(m.no_show_rate)],
    ["buyers", m.buyers_total],
    ["repeat_buyers", m.repeat_buyers],
    ["donated", m.bags_donated],
  ];
}

export default function AdminRescueMetrics() {
  const t = useTranslations("admin.analytics.rescue");
  // REUSES: rescue.dashboard — the button the business marks these bags with (MEH-4480).
  const tBags = useTranslations("rescue.dashboard");
  const [state, setState] = useState(/** @type {{ kind: string, data?: any }} */ ({ kind: "loading" }));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    api
      .get("/admin/rescue/metrics", { params: { days: WINDOW_DAYS } })
      .then((res) => {
        const parsed = MetricsSchema.safeParse(res.data);
        if (live) setState(parsed.success ? { kind: "ready", data: parsed.data } : { kind: "error" });
      })
      .catch((err) => {
        if (live) setState({ kind: err?.response?.status === 404 ? "off" : "error" });
      });
    return () => {
      live = false;
    };
  }, [attempt]);

  if (state.kind === "loading" || state.kind === "off") return null;
  if (state.kind === "error") {
    return <ListLoadError inline message={t("error")} onRetry={() => { setState({ kind: "loading" }); setAttempt((n) => n + 1); }} testId="admin-rescue-metrics-error" />;
  }

  return (
    <Card as="section" padding="lg" data-testid="admin-rescue-metrics" className="[container:rescue-metrics/inline-size]">
      <Heading level={2} size={4}>{t("heading")}</Heading>
      <p className="text-xs text-muted mt-0.5 mb-4">{t("subtitle", { days: WINDOW_DAYS })}</p>
      <div className="grid grid-cols-2 md:grid-cols-4 [@container_rescue-metrics_(max-width:12rem)]:grid-cols-1 gap-3">
        {tiles(state.data).map(([key, value]) => (
          // MEH-4467: the cream tint sets a tile apart inside the card; no frame of its own
          // (bg-bg-subtle was no class at all, so the frame was all a tile had).
          <div key={key} className="bg-background rounded-md p-3">
            <StatNumber
              as="dl"
              label={key === "donated" ? tBags("leftover_donated") : t(`tiles.${key}`)}
              value={value}
              valueTestId={`rescue-metric-${key}`}
            />
          </div>
        ))}
      </div>
    </Card>
  );
}
