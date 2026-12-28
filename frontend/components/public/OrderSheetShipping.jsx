// @ts-check
"use client";

/**
 * Module:   OrderSheetShipping
 * Purpose:  In the order sheet, for «משלוח לכל הארץ»: the day the parcel
 *           leaves (the first dispatch day the business offers, picked for
 *           her) and about how long it takes to arrive. She picks no hour.
 *           Etsy and Shopify show a parcel the same way: a dispatch or
 *           arrival estimate, never a time slot (MEH-4293 research).
 * Does NOT: price the parcel (the quote does, OrderTotals shows it) or decide
 *           which days exist (the server's menu, product_order_shipping.py).
 * History:  MEH-4293 (creation).
 */

import { useLocale, useTranslations } from "next-intl";

import { dayLabel } from "@/lib/product-orders";

/**
 * @param {{ slot: string, terms: { transit_days?: number | null } | null | undefined }} props
 *   slot: the dispatch day's start (ISO), or "" when none is left.
 */
export default function ShippingDay({ slot, terms }) {
  const t = useTranslations("producer.detail.order_sheet");
  const locale = useLocale();
  if (!slot) return null;
  const days = terms?.transit_days ?? null;
  return (
    <p className="text-sm text-text" data-testid="order-sheet-shipping-day">
      {t("shipping_day", { day: dayLabel(slot, locale) })}
      {days ? ` ${t("shipping_transit", { days })}` : ""}
    </p>
  );
}
