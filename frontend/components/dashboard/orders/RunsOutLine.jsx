// @ts-check
"use client";

/**
 * Module:   RunsOutLine
 * Purpose:  MEH-4875: on the order's card and in the day list, what the buyer
 *           asked for if a product runs out. Nothing for the default, which
 *           is what «לסמן שנגמר» does by itself.
 * Related:  OrderCard.jsx, OrderDayRow.jsx, components/public/OrderSheetRunsOut.jsx
 * History:  MEH-4875 (creation)
 */

import { useTranslations } from "next-intl";

const KEYS = /** @type {Record<string, string>} */ ({ replace: "runs_out_replace", ask: "runs_out_ask" });

/** @param {{ order: any }} props */
export default function RunsOutLine({ order }) {
  const t = useTranslations("dashboard.producer.orders.card");
  const key = KEYS[order.runs_out];
  if (!key) return null;
  return <p className="text-sm font-medium text-text" data-testid="order-runs-out">{t(key)}</p>;
}
