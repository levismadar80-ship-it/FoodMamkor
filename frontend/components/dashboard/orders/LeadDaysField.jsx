// @ts-check
"use client";

/**
 * Module:   LeadDaysField
 * Purpose:  «כמה זמן מראש צריך להזמין» in a product row of the orders tab
 *           (MEH-3932): the product is offered only for pickup days at least
 *           that many days off, on the Israel clock. A select, not free text
 *           (dashboard-field-guidance-audit). Saves on change.
 * Touches:  nothing itself — the caller saves (OrderProductsCard.jsx, through
 *           PUT /producers/me/products/{id}/ordering).
 * Does NOT: replace the business's «כמה שעות מראש» setting
 *           (OrderSettingsCard.jsx), which applies to every product. Does NOT
 *           refuse an order — the server does
 *           (backend/app/services/product_lead_days.py).
 * Related:  lib/product-weekdays.js `takesSlot` (the same rule in the sheet)
 * History:  MEH-3932 (creation, 27/11/2026) · MEH-3957 (no fixed width) ·
 *           MEH-4012 (up to 30 days) · MEH-4467 (keeps focus while saving)
 */

import { useTranslations } from "next-intl";

import Select from "@/components/ui/Select";

/**
 * The days she can pick, up to the server's cap (PRODUCT_LEAD_DAYS_MAX = 30,
 * MEH-4012): every day of the first week, then the steps a cake or a holiday
 * order asks for. The slots reach a week past the longest lead on the menu
 * (product_order_slots.horizon_days), so 30 still leaves a week to choose from.
 */
export const LEAD_DAY_CHOICES = [1, 2, 3, 4, 5, 6, 7, 10, 14, 21, 30];

/** The choices, plus a saved value between the steps (8, 9…, set before or
 * through the API) so the select never shows blank for it. */
export function choicesWith(/** @type {number | null | undefined} */ value) {
  if (typeof value !== "number" || LEAD_DAY_CHOICES.includes(value)) return LEAD_DAY_CHOICES;
  return [...LEAD_DAY_CHOICES, value].sort((a, b) => a - b);
}

/**
 * @param {{ id: string, value: number | null | undefined, busy: boolean, onSave: (days: number | null) => void }} props
 */
export default function LeadDaysField({ id, value, busy, onSave }) {
  const t = useTranslations("dashboard.producer.orders.products");
  const current = typeof value === "number" ? String(value) : "";
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1">
      <label htmlFor={id} className="text-sm text-fg-muted">{t("lead")}</label>
      <Select
        id={id}
        inline
        size="xs"
        // Sized to its longest option, not a fixed w-36: «אין צורך להזמין
        // מראש» was cut to «…להזמין מר» at 390 (MEH-3957). The row wraps
        // the select under its label when both don't fit.
        className="max-w-full min-h-touch"
        value={current}
        // aria-busy, not disabled: a disabled select drops keyboard focus on
        // every save (as the switches in OrderProductsCard.jsx).
        aria-busy={busy}
        onChange={(/** @type {any} */ e) => {
          if (busy) return;
          const next = e.target.value;
          if (next !== current) onSave(next === "" ? null : Number(next));
        }}
        data-testid={`lead-days-${id}`}
      >
        <option value="">{t("lead_none")}</option>
        {choicesWith(value).map((n) => (
          <option key={n} value={String(n)}>{t("lead_option", { n })}</option>
        ))}
      </Select>
    </div>
  );
}
