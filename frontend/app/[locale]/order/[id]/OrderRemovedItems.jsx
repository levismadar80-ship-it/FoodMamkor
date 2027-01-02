// @ts-check
"use client";

/**
 * Module:   OrderRemovedItems
 * Purpose:  MEH-4467 — what ran out at the business and came off the order
 *           («נגמר»), under the lines that stay, so a total that went down is
 *           explained. A guest has no email: this is where she reads it.
 * Touches:  nothing; the items arrive with the order (removed_items).
 * Does NOT: offer a replacement (the contact button is below), or show the
 *           old total. Nothing removed draws nothing.
 * Related:  OrderStatusClient.jsx (its Lines),
 *           backend/app/services/product_order_sold_out.py (who writes it).
 * History:  MEH-4467 (creation, 27/12/2026).
 */

import { useTranslations } from "next-intl";

import { isolate } from "@/lib/bidi";
import { orderLineName } from "@/lib/product-variants";
import useWeighedLine from "@/lib/use-weighed-line";
import Box from "@/components/ui/Box";

/** @param {{ items?: Array<{ name: string, variant_name?: string | null, qty: number, price_unit?: string }> }} props */
export default function OrderRemovedItems({ items }) {
  const t = useTranslations("order_status");
  const weighed = useWeighedLine();
  if (!items?.length) return null;
  return (
    <Box tone="sand" corner="card" bare className="space-y-1 p-3 text-sm text-text" data-testid="order-removed-items">
      <p>{t("removed_items")}</p>
      <ul className="space-y-1 text-fg-muted">
        {items.map((item, index) => {
          const name = isolate(orderLineName(item));
          return <li key={`${item.name}-${index}`}>{weighed({ ...item, name }) ?? t("line", { qty: item.qty, name })}</li>;
        })}
      </ul>
    </Box>
  );
}
