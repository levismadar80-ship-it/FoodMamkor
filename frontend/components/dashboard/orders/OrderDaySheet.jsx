// @ts-check
"use client";

/**
 * Module:   OrderDaySheet
 * Purpose:  One order day on one page, to pack from and to drive with: what
 *           to pack (the day's confirmed counts), the pickups by place, and
 *           the deliveries in driving order. Prints on its own.
 * Does NOT: read anything (the page passes the day's groups and pack lines)
 *           or change an order. A place heading shows only when the place has
 *           a name, so a business with one place sees one plain list.
 * Related:  OrderDayRow.jsx (one order), lib/order-day.js (the groups),
 *           lib/daily-stock-owner.js (prepRows), app/[locale]/producer/dashboard/orders/day/
 * History:  MEH-4201 (creation; delivery days stage 3b)
 */

import { useTranslations } from "next-intl";

import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import { prepRows } from "@/lib/daily-stock-owner";
import { orderLineName } from "@/lib/product-variants";
import { isolate } from "@/lib/bidi";
import OrderDayRow from "./OrderDayRow";

/** @param {{ lines: any[] | null, failed: boolean }} props */
function PackList({ lines, failed }) {
  const t = useTranslations("dashboard.producer.orders");
  const rows = (lines ? prepRows(lines) : []).filter((line) => line.confirmed > 0);
  if (!failed && rows.length === 0) return null;
  return (
    <section className="space-y-2 break-inside-avoid" aria-labelledby="order-day-pack" data-testid="order-day-pack">
      <Heading level={2} variant="sans" id="order-day-pack" className="font-bold text-lg text-text">{t("day.pack")}</Heading>
      {failed ? (
        <InlineMessage tone="error">{t("prep.load_error")}</InlineMessage>
      ) : (
        <ul className="text-sm space-y-1">
          {rows.map((line) => (
            <li key={`${line.product_id}-${line.variant_id}`} data-testid="order-day-pack-line">
              {t("prep.line", { count: line.confirmed, name: isolate(orderLineName(line)) })}
              {line.all && <span className="text-fg-muted"> {t("prep.all_kinds")}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** @param {{ id: string, title: string, groups: { label: string, orders: any[] }[] }} props */
function Section({ id, title, groups }) {
  const t = useTranslations("dashboard.producer.orders.day");
  if (groups.length === 0) return null;
  return (
    <section className="space-y-2" aria-labelledby={id} data-testid={id}>
      <Heading level={2} variant="sans" id={id} className="font-bold text-lg text-text">{title}</Heading>
      {groups.map((group) => (
        <div key={group.label || "-"} className="rounded-lg border border-border bg-surface px-4 break-inside-avoid" data-testid="order-day-group">
          {group.label && (
            <Heading level={3} variant="sans" className="pt-3 font-semibold text-base text-text">
              {t("group", { label: isolate(group.label), count: group.orders.length })}
            </Heading>
          )}
          <ul className="divide-y divide-border">
            {group.orders.map((order) => <OrderDayRow key={order.id} order={order} />)}
          </ul>
        </div>
      ))}
    </section>
  );
}

/**
 * @param {{
 *   groups: { pickups: { label: string, orders: any[] }[], deliveries: { label: string, orders: any[] }[] },
 *   packLines: any[] | null, packFailed: boolean,
 * }} props
 */
export default function OrderDaySheet({ groups, packLines, packFailed }) {
  const t = useTranslations("dashboard.producer.orders.day");
  return (
    <div className="space-y-6" data-testid="order-day-sheet">
      <PackList lines={packLines} failed={packFailed} />
      <Section id="order-day-pickups" title={t("pickups")} groups={groups.pickups} />
      <Section id="order-day-deliveries" title={t("deliveries")} groups={groups.deliveries} />
    </div>
  );
}
