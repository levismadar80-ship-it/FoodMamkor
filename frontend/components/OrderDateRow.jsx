// @ts-check
"use client";
/**
 * Module:   OrderDateRow
 * Purpose:  «למתי?» on the businesses list (MEH-4074): «היום · מחר · תאריך אחר»,
 *           and a date field after «תאריך אחר». A chosen date keeps only the
 *           businesses with an open order slot that day.
 * Does NOT: filter anything itself — it hands `YYYY-MM-DD` (or "" to clear) to
 *           `onChange`, and ProducersClient sends it as `?order_date=`. Not the
 *           weekday delivery chip (DeliveryDayRow.jsx); the page shows one of
 *           the two at a time.
 * Related:  lib/order-date.js (the dates), backend/app/services/order_date_filter.py
 * History:  MEH-4074 (creation)
 */

import { useEffect, useRef, useState } from "react";
import { X } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";

import IconButton from "@/components/ui/IconButton";
import Input from "@/components/ui/Input";
import PillChoice from "@/components/ui/PillChoice";
import useIsraelToday from "@/lib/use-israel-today";
import { israelToday } from "@/lib/israel-date";
import { ORDER_DATE_MAX_DAYS, addDays, readOrderDate } from "@/lib/order-date";

/**
 * The date a page opened with `?order_date=` asks for, or "" (lib/order-date.js).
 * @param {{ get: (key: string) => string | null }} searchParams
 */
export function initOrderDate(searchParams) {
  return readOrderDate(searchParams.get("order_date"), israelToday());
}

/**
 * @param {{ value: string, onChange: (date: string) => void }} props
 */
export default function OrderDateRow({ value, onChange }) {
  const t = useTranslations("producers.order_date");
  const tDay = useTranslations("opening_hours"); // the same «היום» (messages-hygiene)
  const today = useIsraelToday();
  const tomorrow = addDays(today, 1);
  const [otherOpen, setOtherOpen] = useState(false);
  const [asked, setAsked] = useState(0);
  const row = useRef(/** @type {HTMLDivElement | null} */ (null));
  // After her tap on «תאריך אחר» the field takes focus, which also scrolls it
  // into view: at 390 the row scrolls sideways and the field opened off screen.
  useEffect(() => {
    if (asked) row.current?.querySelector(/** @type {"input"} */ ("input[type=date]"))?.focus();
  }, [asked]);
  // «תאריך אחר» stays open while its field is in use, even on today's date (review of MEH-4074).
  const choice = otherOpen ? "other" : value === today ? "today" : value === tomorrow ? "tomorrow" : value ? "other" : "";
  const pick = (/** @type {string} */ next) => {
    setOtherOpen(next === "other");
    if (next === "other") setAsked((n) => n + 1);
    if (next === "today") onChange(today);
    else if (next === "tomorrow") onChange(tomorrow);
  };
  const clear = () => {
    setOtherOpen(false);
    onChange("");
  };
  return (
    <div ref={row} className="flex shrink-0 flex-wrap items-center gap-2" data-testid="order-date-row">
      <span className="text-sm font-medium text-text" aria-hidden="true">{t("title")}</span>
      <PillChoice
        hideLabel
        label={t("title")}
        value={choice}
        onChange={pick}
        testId="order-date"
        options={[
          { value: "today", label: tDay("today") },
          { value: "tomorrow", label: t("tomorrow") },
          { value: "other", label: t("other") },
        ]}
      />
      {choice === "other" && (
        <Input
          type="date"
          size="sm"
          inline
          aria-label={t("pick")}
          value={value}
          min={today}
          max={addDays(today, ORDER_DATE_MAX_DAYS)}
          onChange={(event) => {
            // A typed date can pass min/max; the backend would 422 it (review of MEH-4074).
            const typed = readOrderDate(event.target.value, today);
            if (typed) onChange(typed);
          }}
          data-testid="order-date-field"
        />
      )}
      {choice && (
        <IconButton label={t("clear")} onClick={clear} className="text-fg-muted" data-testid="order-date-clear">
          <X size={14} weight="bold" aria-hidden="true" />
        </IconButton>
      )}
    </div>
  );
}
