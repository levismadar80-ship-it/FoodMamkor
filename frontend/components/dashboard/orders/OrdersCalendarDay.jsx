// @ts-check
"use client";

/**
 * Module:   OrdersCalendarDay
 * Purpose:  One day of the orders calendar: the day's heading with how many
 *           orders and their sum, and a row per order (time, who, status,
 *           what, how much, paid or not). A tap on a row opens the full order
 *           card under it, with every action the board has.
 * Does NOT: load or group orders (OrdersCalendar.jsx, lib/order-calendar.js)
 *           or change an order itself (OrderCard.jsx does).
 * Related:  OrderCard.jsx · lib/product-orders.js (hhmm, dayLabel, shekelsText,
 *           toPayAgorot) · lib/order-paid.js
 * History:  Refs MEH-3962 (creation, 9/12/2026 — Cake it's «יומן הזמנות»)
 */

import { Fragment, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import StatePill from "@/components/ui/StatePill";
import Heading from "@/components/ui/Heading";
import Pressable from "@/components/ui/Pressable";
import { orderLineName } from "@/lib/product-variants";
import useWeighedLine from "@/lib/use-weighed-line";  // MEH-3962
import { dayLabel, hasNoHour, hhmm, orderSumText, shekelsText, toPayAgorot } from "@/lib/product-orders";
import { isOwed } from "@/lib/order-paid";
import { statusWord } from "@/lib/parcel";  // MEH-4467
import { prepDayName } from "@/lib/daily-stock-owner";
import { Link } from "@/i18n/navigation";
import OrderCard from "./OrderCard";

const SHOWN_LINES = 2;

/**
 * «עוגת שוקולד ×1 · קאפקייק ×24», the first two lines; a weighed line by its
 * weight (MEH-3962). @param {{ items?: any[] }} order
 * @param {ReturnType<typeof useWeighedLine>} weighed
 */
function linesText(order, weighed) {
  const items = order.items ?? [];
  const text = items
    .slice(0, SHOWN_LINES)
    .map((l) => weighed({ ...l, name: orderLineName(l) }) ?? `${orderLineName(l)} ×${l.qty}`)
    .join(" · ");
  return items.length > SHOWN_LINES ? `${text} …` : text;
}

/** @param {{ order: any }} props */
function PaidLine({ order }) {
  const tPaid = useTranslations("dashboard.producer.orders.paid");
  // The server decides what is still owed (product_order_paid.is_owed).
  if (order.paid_at) return <span className="text-xs text-primary">{tPaid("paid")}</span>;
  return isOwed(order) ? <span className="text-xs text-fg-muted">{tPaid("unpaid")}</span> : null;
}

// MEH-4467: on a day of orders only what waits for the business or the buyer is
// a pill; taken on, handed over or ended is text (StatePill `inList`).
/** @type {Record<string, string>} */
const STATUS_TONE = { pending: "warning", change_proposed: "warning" };

/** @param {{ order: any, open: boolean, onToggle: () => void }} props */
function CalendarOrderRow({ order, open, onToggle }) {
  const t = useTranslations("dashboard.producer.orders");
  const weighed = useWeighedLine();
  return (
    <Pressable
      onClick={onToggle}
      aria-expanded={open}
      className="w-full text-start flex flex-wrap items-start gap-x-3 rounded-lg border border-border bg-surface-card p-3 min-h-touch hover:border-primary/40 focus-visible:ring-2 focus-visible:ring-primary"
      data-testid="calendar-order-row"
    >
      <span className="font-semibold tabular-nums text-text shrink-0">{hasNoHour(order) ? "—" : hhmm(order.handover_start ?? order.slot_start)}</span>
      <span className="flex-1 basis-28 min-w-0 space-y-0.5">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-text truncate own-direction">{order.customer_name}</span>
          <StatePill inList tone={STATUS_TONE[order.status]} className="max-w-full !whitespace-normal">{t(`status.${statusWord(order)}`)}</StatePill>
          {order.change_request && <StatePill inList tone="warning" className="max-w-full !whitespace-normal">{t("change_request.mark")}</StatePill>}
        </span>
        <span className="block text-sm text-fg-muted truncate">{linesText(order, weighed)}</span>
      </span>
      <span className="ms-auto flex flex-col items-end gap-0.5">
        <span className="font-semibold tabular-nums text-text">{orderSumText(toPayAgorot(order))}</span>
        <PaidLine order={order} />
      </span>
    </Pressable>
  );
}

/**
 * @param {{ group: { day: string, orders: any[], count: number, totalAgorot: number },
 *   today: string, onChanged: (order: any) => void, payLink?: string | null }} props
 */
export default function OrdersCalendarDay({ group, today, onChanged, payLink = null }) {
  const t = useTranslations("dashboard.producer.orders.calendar");
  const tOrders = useTranslations("dashboard.producer.orders");
  const locale = useLocale();
  const [openId, setOpenId] = useState(/** @type {string | null} */ (null));
  const tPrep = useTranslations("dashboard.producer.orders.prep");
  const isToday = group.day === today;
  return (
    <section className="space-y-2" data-testid="calendar-day" data-day={group.day}>
      <div className="flex items-baseline justify-between gap-2">
        <Heading level={3} className={`text-base font-bold ${isToday ? "!text-primary" : ""}`}>
          {dayLabel(`${group.day}T12:00:00Z`, locale)}
          {isToday && ` · ${tOrders("tabs.today")}`}
        </Heading>
        <span className="text-sm text-fg-muted" data-testid="calendar-day-total">
          {t("day_total", { count: group.count, total: shekelsText(group.totalAgorot) })}
        </span>
      </div>
      <ul className="space-y-2">
        {group.orders.map((order) => (
          // OrderCard is an <li> of its own: the open card is the next item of the list.
          <Fragment key={order.id}>
            <li>
              <CalendarOrderRow order={order} open={openId === order.id} onToggle={() => setOpenId(openId === order.id ? null : order.id)} />
            </li>
            {openId === order.id && <OrderCard order={order} onChanged={onChanged} payLink={payLink} />}
          </Fragment>
        ))}
      </ul>
      {/* The day sheet (MEH-4201) already packs, routes and prints one day from today on. */}
      {group.day >= today && (
        <Link
          href={`/producer/dashboard/orders/day?d=${group.day}`}
          className="inline-flex items-center min-h-touch text-sm font-semibold text-primary underline-offset-2 hover:underline focus-ring rounded-sm"
          data-testid="calendar-day-sheet-link"
        >
          {tPrep("day_link", { day: prepDayName(group.day, locale, tOrders) })}
        </Link>
      )}
    </section>
  );
}
