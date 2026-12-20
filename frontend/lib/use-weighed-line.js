// @ts-check
"use client";

/**
 * Module:   use-weighed-line
 * Purpose:  An order line of a product priced by weight, as its weight:
 *           «300 גרם עגבניות שרי», «1.5 ק״ג תפוחי אדמה» (MEH-3962 persona
 *           day: «3 × עגבניות שרי» read as three boxes to a farmer packing
 *           300 g). null for a counted line, so the caller keeps its own
 *           «2 × חלה».
 * Does NOT: decide what is weighed (weighedAmount in lib/product-orders.js),
 *           or print the line's add-ons and note (the caller does).
 * Related:  backend/app/services/product_order_outbox.py item_line_text (the
 *           same rule for emails and the calendar link)
 * History:  MEH-3962 (creation, 15/12/2026)
 */

import { useTranslations } from "next-intl";
import { weighedAmount } from "@/lib/product-orders";

/** @typedef {{ price_unit?: string | null, qty: number, name: string }} WeighedLine */

/** @returns {(line: WeighedLine) => string | null} */
export default function useWeighedLine() {
  const tLine = useTranslations("common.weighed_line");
  return ({ price_unit: unit, qty, name }) => {
    const amount = weighedAmount(unit, qty);
    if (!amount) return null;
    return "kg" in amount ? tLine("kg", { kg: amount.kg, name }) : tLine("grams", { grams: amount.grams, name });
  };
}
