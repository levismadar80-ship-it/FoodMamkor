// @ts-check
"use client";
/**
 * Module:   use-quantity-text
 * Purpose:  A product's minimum and step in words: the line under its name
 *           («מזמינים לפחות 12, בכפולות של 6»), and what a cart line says when
 *           the amount cannot be sent. A weighed product reads «300 גרם».
 * Does NOT: decide what fits (lib/order-quantity.js). The refusal is the
 *           server's own sentence, `error.api.<code>`, so both read the same.
 * Related:  components/public/ProductWeekdaysLine.jsx, OrderSheetLines.jsx
 * History:  27/12/2026 (creation)
 */

import { useTranslations } from "next-intl";

import { quantityRule } from "@/lib/order-quantity";
import useWeighedLine from "@/lib/use-weighed-line";

export default function useQuantityText() {
  const t = useTranslations("product_weekdays");
  const tError = useTranslations("error.api");
  const weighed = useWeighedLine();
  /** @param {any} product @param {number} qty */
  const amount = (product, qty) => weighed({ price_unit: product.price_unit, qty, name: "" })?.trim() ?? String(qty);
  return {
    /** The rule's line, or null with no rule. @param {any} product */
    ruleLine(product) {
      const { least, step } = quantityRule(product);
      if (step === 1) return least === 1 ? null : t("qty_least", { least: amount(product, least) });
      if (least === step) return t("qty_step", { step: amount(product, step) });
      return t("qty_both", { least: amount(product, least), step: amount(product, step) });
    },
    /** @param {NonNullable<ReturnType<typeof import("@/lib/order-quantity").quantityMiss>>} miss */
    missLine({ product, qty, rule }) {
      const have = amount(product, qty);
      return qty < rule.least
        ? tError("order_below_product_min", { name: product.name, least: amount(product, rule.least), qty: have })
        : tError("order_off_product_step", { name: product.name, step: amount(product, rule.step), qty: have });
    },
  };
}
