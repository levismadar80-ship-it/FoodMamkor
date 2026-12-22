// @ts-check
"use client";
/**
 * Module:   WhenFilter
 * Purpose:  What the one «מתי?» filter shows outside the panel (MEH-4074): the
 *           removable tag of the picked date, and the heading over the
 *           businesses that stated no day.
 * Does NOT: pick the date (OrderDateRow.jsx) or split the list (lib/date-match.js).
 */
import { useLocale, useTranslations } from "next-intl";

import AppliedFilterPill from "@/components/AppliedFilterPill";
import Heading from "@/components/ui/Heading";
import { formatDate } from "@/lib/format-date";
import { addDays } from "@/lib/order-date";
import useIsraelToday from "@/lib/use-israel-today";

/** «היום», «מחר» or «24.12.2026», with a ✕ that clears only the date.
 * @param {{ date: string, onRemove: () => void, testId: string }} props */
export function WhenPill({ date, onRemove, testId }) {
  const t = useTranslations();
  const locale = useLocale();
  const today = useIsraelToday();
  const label = date === today ? t("opening_hours.today")
    : date === addDays(today, 1) ? t("producers.order_date.tomorrow") : formatDate(date, locale);
  return <AppliedFilterPill label={label} onRemove={onRemove} testId={testId} />;
}

/** @param {{ className?: string }} props */
export function ArrangementHeading({ className = "" }) {
  const t = useTranslations("producers.order_date");
  return (
    <Heading level={2} size={4} variant="sans" className={`!text-base !font-semibold !text-text ${className}`.trim()} data-testid="arrangement-heading">
      {t("by_arrangement")}
    </Heading>
  );
}
