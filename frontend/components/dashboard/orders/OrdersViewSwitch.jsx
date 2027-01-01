// @ts-check
"use client";

/**
 * Module:   OrdersViewSwitch
 * Purpose:  The owner's orders by status (OrdersBoard) or by day / week / month
 *           (OrdersCalendar), with one quiet button to the other view. Opens
 *           on the lists; there the button sits on the row above the cards.
 * Does NOT: load the lists' orders (orders/page.js does) or the calendar's
 *           (OrdersCalendar loads its own range).
 * History:  Refs MEH-3962 (creation, 9/12/2026)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import { CalendarBlank, ListBullets } from "@phosphor-icons/react";
import Button from "@/components/ui/Button";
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
  const byDate = mode === "date";
  const Icon = byDate ? ListBullets : CalendarBlank;
  // Names the view it opens; the view on screen says itself which one it is.
  const other = !bare && (
    <Button
      variant="text"
      size="sm"
      className="-ms-3"
      leadingIcon={<Icon size={18} aria-hidden="true" />}
      onClick={() => setMode(byDate ? "status" : "date")}
      data-testid="orders-mode"
    >
      {t(byDate ? "mode_status" : "mode_date")}
    </Button>
  );
  if (byDate) {
    return (
      <div className="space-y-3">
        <div>{other}</div>
        <OrdersCalendar board={orders} payLink={payLink} onChanged={onChanged} />
      </div>
    );
  }
  return <OrdersBoard orders={orders} onChanged={onChanged} payLink={payLink} tools={tools} searchable={!bare} canPractice={canPractice} action={other || null} />;
}
