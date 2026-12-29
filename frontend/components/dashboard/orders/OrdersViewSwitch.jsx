// @ts-check
"use client";

/**
 * Module:   OrdersViewSwitch
 * Purpose:  «לפי מצב» or «לפי תאריך» above the owner's orders: the status
 *           lists she has today (OrdersBoard) or the day / week / month
 *           calendar (OrdersCalendar). Opens on the lists, so nothing moves
 *           for a business that never taps it.
 * Does NOT: load the lists' orders (orders/page.js does) or the calendar's
 *           (OrdersCalendar loads its own range).
 * History:  Refs MEH-3962 (creation, 9/12/2026)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import PillChoice from "@/components/ui/PillChoice";
import OrdersBoard from "./OrdersBoard";
import OrdersCalendar from "./OrdersCalendar";

/**
 * `bare` (MEH-4467): she has no order yet, so there is nothing to sort or
 * search; the group buys and bags show without the two controls.
 * @param {{ orders: any[], onChanged: (order: any) => void, payLink?: string | null, tools?: any, bare?: boolean, canPractice?: boolean }} props
 */
export default function OrdersViewSwitch({ orders, onChanged, payLink = null, tools, bare = false, canPractice = false }) {
  const t = useTranslations("dashboard.producer.orders.calendar");
  const [mode, setMode] = useState("status");
  const options = [
    { value: "status", label: t("mode_status") },
    { value: "date", label: t("mode_date") },
  ];
  return (
    <div className="space-y-3">
      {!bare && <PillChoice label={t("mode_label")} hideLabel value={mode} options={options} onChange={setMode} testId="orders-mode" />}
      {mode === "date" ? <OrdersCalendar board={orders} payLink={payLink} onChanged={onChanged} /> : <OrdersBoard orders={orders} onChanged={onChanged} payLink={payLink} tools={tools} searchable={!bare} canPractice={canPractice} />}
    </div>
  );
}
