// @ts-check
"use client";

/**
 * Module:   PrepDone
 * Purpose:  The circle at the start of a row of «מה להכין»: a tap marks it
 *           ready, another takes the mark off; and the line under a row that an
 *           order raised after it was marked («הוכנו 8, נוספו 2 בהזמנה חדשה»).
 * Does NOT: save (OrderPrepList.jsx does) or change an order's status.
 * Related:  lib/daily-stock-owner.js (when a row is ready),
 *           backend/app/services/prep_done.py
 * History:  MEH-4821 (creation, Sapir 01/01/2027)
 */

import { useTranslations } from "next-intl";
import { CheckCircle, Circle } from "@phosphor-icons/react";

import IconButton from "@/components/ui/IconButton";
import { isPrepDone, prepTotal } from "@/lib/daily-stock-owner";

/** @param {{ item: any, name: string, onMark: (item: any, qty: number) => void }} props */
export default function PrepDone({ item, name, onMark }) {
  const t = useTranslations("dashboard.producer.orders.prep");
  if (!item.key) return null;
  const done = isPrepDone(item);
  const Icon = done ? CheckCircle : Circle;
  return (
    <IconButton
      label={t("mark", { name })}
      aria-pressed={done}
      onClick={() => onMark(item, done ? 0 : prepTotal(item))}
      className="-ms-2 flex size-touch shrink-0 items-center justify-center rounded-full focus-ring"
      data-testid="orders-prep-done"
    >
      <Icon size={24} weight={done ? "fill" : "regular"} className={done ? "text-primary" : "text-fg-muted"} aria-hidden="true" />
    </IconButton>
  );
}

/** What came in after the mark. @param {{ item: any }} props */
export function PrepAdded({ item }) {
  const t = useTranslations("dashboard.producer.orders.prep");
  if (!item.key || !item.done || isPrepDone(item)) return null;
  const weighed = item.price_unit === "kg" || item.price_unit === "100g";
  return (
    <span className="block text-sm font-medium text-primary" data-testid="orders-prep-added">
      {weighed ? t("added_weight") : t("added", { done: item.done, added: prepTotal(item) - item.done })}
    </span>
  );
}
