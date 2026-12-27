// @ts-check
"use client";

/**
 * Module:   use-line-text
 * Purpose:  One order line as text: a weight for a weighed product, «2 × name»
 *           for a counted one, the same on the card, in the edit form and in
 *           the message to the customer.
 * Related:  OrderCard.jsx, OrderEditDialog.jsx, OrderEditResult.jsx
 * History:  Refs MEH-3962 (moved out of OrderCard.jsx, 26/12/2026)
 */

import { useTranslations } from "next-intl";

import { isolate } from "@/lib/bidi";  // MEH-3978
import { orderLineName } from "@/lib/product-variants";  // MEH-3617
import useWeighedLine from "@/lib/use-weighed-line";  // MEH-3962

/** @returns {(line: any) => string} */
export default function useLineText() {
  const t = useTranslations("dashboard.producer.orders.card");
  const weighed = useWeighedLine();
  return (line) => {
    const name = isolate(orderLineName(line));
    return weighed({ ...line, name }) ?? t("line", { qty: line.qty, name });
  };
}
