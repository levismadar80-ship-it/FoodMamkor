// @ts-check
"use client";

/**
 * Module:   OrderDayRow
 * Purpose:  One order on the day sheet: who, when, what to hand over, and for
 *           a delivery where to drive, with a call button and Waze / Google.
 * Does NOT: change the order (no status, no «נמסר» — the board does that,
 *           OrderCard.jsx) or send a message to the customer.
 * Related:  OrderDaySheet.jsx (the groups), lib/nav-links.js, lib/contact-method.js
 * History:  MEH-4201 (creation; delivery days stage 3b)
 *
 * Links are `print:hidden`: globals.css prints every href after its link, so a
 * printed sheet shows the phone and address as text instead.
 */

import { useTranslations } from "next-intl";
import { Phone } from "@phosphor-icons/react";

import Badge from "@/components/ui/Badge";
import { AddressNavLinks } from "@/components/NavAppGlyphs";
import { telHref } from "@/lib/contact-method";
import { addressLine } from "@/lib/address-line";
import { addressNavLinks } from "@/lib/nav-links";
import { isOwed } from "@/lib/order-paid";
import { localPhone, rangeEnds } from "@/lib/product-orders";
import { orderLineName } from "@/lib/product-variants";
import { isolate } from "@/lib/bidi";

/** @param {{ order: any }} props */
function DeliveryWhere({ order }) {
  const t = useTranslations("dashboard.producer.orders.card");
  const links = addressNavLinks(order.delivery_address, order.delivery_city);
  return (
    <>
      <p className="text-sm text-text" data-testid="order-day-address">
        {t("address", { address: isolate(addressLine(order.delivery_address, order.delivery_city)) })}
      </p>
      {links && (
        <div className="print:hidden -mx-4">
          <AddressNavLinks links={links} testId="order-day-nav" />
        </div>
      )}
    </>
  );
}

/** «09:00–10:00», one left-to-right run (lib/product-orders.js rangeEnds). */
function slotText(/** @type {any} */ order) {
  const { from, until } = rangeEnds(order.slot_start, order.slot_end);
  return `${from}–${until}`;
}

/** @param {{ order: any }} props */
export default function OrderDayRow({ order }) {
  const t = useTranslations("dashboard.producer.orders.card");
  const tPaid = useTranslations("dashboard.producer.orders.paid");
  const tStatus = useTranslations("order_status");
  const phone = localPhone(order.customer_phone);
  const call = order.customer_phone ? telHref(`+${order.customer_phone}`) : null;
  return (
    <li className="py-3 space-y-1 break-inside-avoid" data-testid="order-day-row">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-semibold text-text">{order.customer_name}</span>
        {order.customer_phone && <span className="text-sm text-fg-muted" dir="ltr">{phone}</span>}
      </div>
      <p className="text-xs text-fg-muted">
        {slotText(order)}
        {isOwed(order) && (
          <span className="ms-2" data-testid="order-day-owed"><Badge variant="accent" size="sm">{tPaid("unpaid")}</Badge></span>
        )}
      </p>
      <ul className="text-sm text-text">
        {order.items.map((/** @type {any} */ line, /** @type {number} */ index) => (
          <li key={`${line.name}-${index}`}>
            {t("line", { qty: line.qty, name: isolate(orderLineName(line)) })}
            {line.note && <span className="block text-xs text-fg-muted">{tStatus("line_note", { note: isolate(line.note) })}</span>}
          </li>
        ))}
      </ul>
      {order.note && <p className="text-sm text-fg-muted">{t("note", { note: isolate(order.note) })}</p>}
      {order.fulfilment === "delivery" && <DeliveryWhere order={order} />}
      {call && (
        <a
          href={call}
          className="print:hidden inline-flex items-center gap-1.5 min-h-touch text-sm font-semibold text-primary focus-ring rounded-sm"
          data-testid="order-day-call"
        >
          <Phone size={16} aria-hidden="true" />
          {t("phone")}
        </a>
      )}
    </li>
  );
}
