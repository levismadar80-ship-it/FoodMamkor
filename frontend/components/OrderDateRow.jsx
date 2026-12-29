// @ts-check
"use client";
/**
 * Module:   OrderDateRow
 * Purpose:  «מתי?» on home, the businesses list and the map (MEH-4074): «היום · מחר · תאריך אחר»,
 *           and a date field after «תאריך אחר». A chosen date keeps only the
 *           businesses a customer can receive from that day, and lists the
 *           ones that stated no day last.
 * Does NOT: filter anything itself — it hands `YYYY-MM-DD` (or "" to clear) to
 *           `onChange`, and the page sends it as `?available_on=`.
 * Related:  lib/order-date.js (the dates), backend/app/services/available_on.py
 * History:  MEH-4074 (creation)
 */

import { useEffect, useRef, useState } from "react";
import { X } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";

import IconButton from "@/components/ui/IconButton";
import DateField from "@/components/ui/DateField";
import PillChoice from "@/components/ui/PillChoice";
import SmallTitle from "@/components/ui/SmallTitle";
import useIsraelToday from "@/lib/use-israel-today";
import { israelToday } from "@/lib/israel-date";
import { ORDER_DATE_MAX_DAYS, addDays, readOrderDate } from "@/lib/order-date";

/**
 * The date a page opened with `?available_on=` (or an old `?order_date=` link) asks for, or "" (lib/order-date.js).
 * @param {{ get: (key: string) => string | null }} searchParams
 * @param {string} [today] useIsraelToday() when called while rendering (MEH-4100)
 */
export function initOrderDate(searchParams, today) {
  const raw = searchParams.get("available_on") || searchParams.get("order_date");
  // The clock is read only when there is a date to judge: a clock read fails the build of a prerendered page.
  return raw ? readOrderDate(raw, today ?? israelToday()) : "";
}

/**
 * @param {{ value: string, onChange: (date: string) => void, showTitle?: boolean }} props showTitle=false: the caller's heading already asks «מתי?»
 */
export default function OrderDateRow({ value, onChange, showTitle = true }) {
  const t = useTranslations("producers.order_date");
  const tDay = useTranslations("opening_hours"); // the same «היום» (messages-hygiene)
  const today = useIsraelToday();
  const tomorrow = addDays(today, 1);
  const [otherOpen, setOtherOpen] = useState(false);
  const [asked, setAsked] = useState(0);
  // Cleared from outside the row (the applied tag, «ניקוי הכל»): close the field too.
  const [seenValue, setSeenValue] = useState(value);
  if (value !== seenValue) {
    setSeenValue(value);
    if (!value) setOtherOpen(false);
  }
  const row = useRef(/** @type {HTMLDivElement | null} */ (null));
  // After her tap on «תאריך אחר» the field takes focus, which also scrolls it
  // into view: at 390 the row scrolls sideways and the field opened off screen.
  useEffect(() => {
    if (asked) row.current?.querySelector(/** @type {"button"} */ ('[data-testid="order-date-field"]'))?.focus();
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
      {showTitle && <SmallTitle as="span" aria-hidden="true">{t("title")}</SmallTitle>}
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
      {/* The field and the ✕ wrap together, so the ✕ is never alone on a line. */}
      <div className="flex items-center gap-2 empty:hidden">
      {choice === "other" && (
        <DateField
          size="sm"
          block={false}
          ariaLabel={t("pick")}
          clearable={false}
          value={value}
          min={today}
          max={addDays(today, ORDER_DATE_MAX_DAYS)}
          onChange={(picked) => {
            // The calendar keeps her inside min/max; the check stays so a bad
            // value never reaches the backend (review of MEH-4074).
            const typed = readOrderDate(picked, today);
            if (typed) onChange(typed);
          }}
          testId="order-date-field"
        />
      )}
      {choice && (
        <IconButton label={t("clear")} onClick={clear} className="text-fg-muted" data-testid="order-date-clear">
          <X size={14} weight="bold" aria-hidden="true" />
        </IconButton>
      )}
      </div>
    </div>
  );
}
