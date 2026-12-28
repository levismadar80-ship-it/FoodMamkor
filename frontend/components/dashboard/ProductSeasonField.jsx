// @ts-check
"use client";
/**
 * Module:   ProductSeasonField
 * Purpose:  «נמכר רק בתקופה מסוימת?» in the owner's product form: the first and
 *           the last day the product is sold, each optional. After the last
 *           day it leaves the business page by itself and stays here.
 * Does NOT: save. The product form does, and refuses a form whose last day is
 *           before its first (seasonBackwards) before the request.
 * Related:  lib/product-weekdays.js (what a buyer sees and can pick),
 *           backend/app/services/product_weekdays.py (the refusal),
 *           components/dashboard/ProductMoreFields.jsx (the host)
 * History:  26/12/2026 (creation)
 */

import { useTranslations } from "next-intl";

import DateField from "@/components/ui/DateField";
import InlineMessage from "@/components/ui/InlineMessage";
import { hasSeason } from "@/lib/product-weekdays";
import OptionalMark from "@/components/ui/OptionalMark";

/** Whether the form's last day is before its first. @param {Record<string, any>} f */
export function seasonBackwards(f) {
  return Boolean(f.available_from && f.available_until && f.available_until < f.available_from);
}

/** The form's two dates as the API takes them: empty is null. @param {Record<string, any>} f */
export function seasonPayload(f) {
  return { available_from: f.available_from || null, available_until: f.available_until || null };
}

/** The season is over: the product is off the page. @param {any} product @param {string} today YYYY-MM-DD */
export function seasonOver(product, today) {
  return hasSeason(product) && Boolean(product.available_until) && product.available_until < today;
}

/** @param {{ idPrefix: string, form: Record<string, any>, set: (p: Record<string, any>) => void }} props */
export default function ProductSeasonField({ idPrefix, form, set }) {
  const t = useTranslations("product_weekdays");
  const tDates = useTranslations("rescue.schedule");
  const tError = useTranslations("error.api");
  const backwards = seasonBackwards(form);
  return (
    <div role="group" aria-labelledby={`${idPrefix}-season-heading`} data-testid="product-season-field">
      <p id={`${idPrefix}-season-heading`} className="text-xs text-fg-muted mb-1">{t("season_title")}</p>
      <p id={`${idPrefix}-season-where`} className="text-xs text-fg-muted mb-2">{t("season_where")}</p>
      <div className="grid grid-cols-2 gap-3">
        <DateField size="sm" id={`${idPrefix}-season-from`} testId="product-season-from" label={<>{tDates("holiday_from")} <OptionalMark /></>} clearable
          value={form.available_from || ""} onChange={(v) => set({ available_from: v || null })} describedBy={`${idPrefix}-season-where`} />
        <DateField size="sm" id={`${idPrefix}-season-until`} testId="product-season-until" label={<>{tDates("holiday_to")} <OptionalMark /></>} clearable
          value={form.available_until || ""} onChange={(v) => set({ available_until: v || null })} invalid={backwards}
          describedBy={backwards ? `${idPrefix}-season-error` : undefined} />
      </div>
      {backwards && <InlineMessage tone="error" className="mt-1" id={`${idPrefix}-season-error`}>{tError("product_season_order")}</InlineMessage>}
    </div>
  );
}
