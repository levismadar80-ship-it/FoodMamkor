// @ts-check
"use client";
/**
 * Module:   ProductWeekdaysLine
 * Purpose:  «זמין בימי שישי» / «זמין בימים ה׳–ו׳» under a product's name, on
 *           the business page row and in the product sheet (MEH-3618).
 *           Nothing for a product made every day.
 * Does NOT: stop adding to the cart — the order sheet offers only matching
 *           days (lib/product-weekdays.js).
 * History:  MEH-3618 (creation) · MEH-3932 (also «צריך להזמין N ימים מראש») ·
 *           27/12/2026 (also «מזמינים לפחות 6»)
 */

import { useLocale, useTranslations } from "next-intl";

import { availabilityLine } from "@/lib/product-weekdays";
import useQuantityText from "@/lib/use-quantity-text";

/** @param {{ product: any, className?: string }} props */
export default function ProductWeekdaysLine({ product, className = "text-xs text-fg-muted mt-0.5" }) {
  const t = useTranslations("product_weekdays");
  const locale = useLocale();
  const { ruleLine } = useQuantityText();
  const line = [ruleLine(product), availabilityLine(product, t, locale)].filter(Boolean).join(" · ");
  if (!line) return null;
  return <p className={className} data-testid="product-weekdays-line">{line}</p>;
}
