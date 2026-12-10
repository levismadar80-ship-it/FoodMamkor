// @ts-check
"use client";

/**
 * Module:   OrderMarginLine
 * Purpose:  On the owner's order card, what is left from the order after the
 *           cost she entered for its products (materials and her own work).
 * Does NOT: work the figure out — the server sends `margin` (or null) from the
 *           cost copied onto each line when the order was placed
 *           (backend/app/services/product_order_margin.py).
 * History:  MEH-3962 (creation; Cake it-style «כמה נשאר» per order)
 */
import { useTranslations } from "next-intl";
import { shekelsText } from "@/lib/product-orders";

/** @param {{ margin?: { left_agorot: number } | null }} props */
export default function OrderMarginLine({ margin }) {
  const t = useTranslations("dashboard.producer.orders.card");
  if (!margin) return null;
  const left = margin.left_agorot;
  return (
    <p data-testid="order-margin">
      {left >= 0 ? t("margin_left", { left: shekelsText(left) }) : t("margin_loss", { loss: shekelsText(-left) })}
    </p>
  );
}
