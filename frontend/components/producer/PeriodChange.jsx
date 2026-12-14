// @ts-check
"use client";

/**
 * Module:   PeriodChange
 * Purpose:  MEH-4036 — one line under a «תובנות» number: how it compares
 *           with the same-length period just before it («+20% לעומת 30
 *           הימים הקודמים»). Both periods 0, the `total` period, or a payload
 *           without `previous_windows` → nothing.
 * Does NOT: count anything (backend producer_insights `previous_windows`).
 * Related:  app/[locale]/producer/dashboard/insights/page.js (WindowedMetricCard).
 * History:  MEH-4036 (creation); MEH-4467 (under 10 before → the count, not a percent).
 */

import { useTranslations } from "next-intl";

const COMPARED_PERIODS = ["last_7d", "last_30d"];
// MEH-4467: under this many in the period before, a percent misleads (713
// views against 1 read «+71,200%»); the count before is shown instead.
const SMALL_BASE = 10;

/**
 * @param {number | undefined} current
 * @param {number | undefined} previous
 * @returns {{ kind: "up" | "down" | "same" | "previous_count", percent: number | null } | null}
 */
export function periodChange(current, previous) {
  if (typeof current !== "number" || typeof previous !== "number") return null;
  if (current === 0 && previous === 0) return null;
  if (current === previous) return { kind: "same", percent: 0 };
  if (previous < SMALL_BASE) return { kind: "previous_count", percent: null };
  const percent = Math.round((Math.abs(current - previous) / previous) * 100);
  if (percent === 0) return { kind: "same", percent: 0 };
  return { kind: current > previous ? "up" : "down", percent };
}

/** @param {{ current?: number, previous?: Record<string, number> | null, period: string }} props */
export default function PeriodChange({ current, previous, period }) {
  const t = useTranslations("dashboard.producer.insights_period.compare");
  if (!COMPARED_PERIODS.includes(period)) return null;
  const change = periodChange(current, previous?.[period]);
  if (!change) return null;
  const span = t(`span_${period}`);
  return (
    <p
      data-testid="period-change"
      className={`mt-1 text-sm tabular-nums ${change.kind === "up" ? "text-primary" : "text-fg-muted"}`}
    >
      {/* The signed figure is its own LTR run: in an RTL line a leading
          "+20%" would otherwise display as "20%+" (MEH-4036 review). */}
      {t.rich(change.kind, {
        percent: change.percent ?? 0,
        count: previous?.[period] ?? 0,
        span,
        num: (chunks) => <bdi dir="ltr">{chunks}</bdi>,
      })}
    </p>
  );
}
