// @ts-check
"use client";

/**
 * Module:   OrderDayRow
 * Purpose:  One order on the day sheet: who, when, what to hand over, and for
 *           a delivery where to drive, with a call button and Waze / Google.
 * Does NOT: change the order (no status, no «נמסר» — the board does that,
 *           OrderCard.jsx) or send a message itself: the reminder is a
 *           wa.me link she sends (lib/order-reminder.js), shown only for an
 *           order she added herself: the site already reminds the buyer of a
 *           site order the day before (product_order_outbox.py, day_before).
 * Related:  OrderDaySheet.jsx (the groups), lib/nav-links.js, lib/contact-method.js
 * History:  MEH-4201 (creation; delivery days stage 3b); MEH-4202 (the
 *           WhatsApp reminder); MEH-4186 (the sum to collect on an unpaid order)
 *
 * Links are `print:hidden`: globals.css prints every href after its link, so a
 * printed sheet shows the phone and address as text instead.
 */

import { surfaceLook } from "@/components/ui/surface-look";
import { useLocale, useTranslations } from "next-intl";
import { Phone, WhatsappLogo } from "@phosphor-icons/react";

import Badge from "@/components/ui/Badge";
import Link from "@/components/ui/Link";
import NavigateButton from "@/components/NavigateButton";
import { telHref } from "@/lib/contact-method";
import { addressLine } from "@/lib/address-line";
import { deliveryNavLinks } from "@/lib/nav-links";
import { isOwed } from "@/lib/order-paid";
import { leftAgorot } from "@/lib/order-payments";
import { dayLabel, estimateKind, handoverOf, localPhone, rangeEnds, shekelsText } from "@/lib/product-orders";
import { orderLineName } from "@/lib/product-variants";
import useWeighedLine from "@/lib/use-weighed-line";  // MEH-3962
import { isolate } from "@/lib/bidi";
import GiftFacts from "@/components/dashboard/orders/GiftFacts"; // MEH-4876
import RunsOutLine from "@/components/dashboard/orders/RunsOutLine"; // MEH-4875
import { giftPhoneText } from "@/lib/order-gift"; // MEH-4876
import { reminderText } from "@/lib/order-reminder";
import useIsraelToday from "@/lib/use-israel-today";
import { getWhatsAppHref } from "@/lib/utils";
import ExternalLink from "@/components/ui/ExternalLink";

/** @param {{ order: any }} props */
function DeliveryWhere({ order }) {
  const t = useTranslations("dashboard.producer.orders.card");
  const links = deliveryNavLinks(order.delivery_address, order.delivery_city);
  return (
    <>
      <p className="text-sm text-text" data-testid="order-day-address">
        {t("address", { address: isolate(addressLine(order.delivery_address, order.delivery_city)) })}
      </p>
      {links && (
        <div className="print:hidden pt-3">
          <NavigateButton links={links} testId="order-day-nav" place={isolate(addressLine(order.delivery_address, order.delivery_city))} className="w-full sm:w-auto" />
        </div>
      )}
    </>
  );
}

/**
 * When the order goes out: «09:00–10:00», one left-to-right run
 * (lib/product-orders.js rangeEnds). MEH-4293: a parcel has a day to send it
 * and no hour, in the order card's own words. MEH-4012: a day order whose hour
 * is not agreed yet says so.
 * @param {{ order: any }} props
 */
function SlotText({ order }) {
  const t = useTranslations("dashboard.producer.orders.card");
  // «השעה בתיאום» lives once, under settings (messages-hygiene: no duplicate values).
  const tSettings = useTranslations("dashboard.producer.orders.settings");
  const locale = useLocale();
  if (order.fulfilment === "shipping") return t("slot_shipping", { day: dayLabel(order.slot_start, locale) });
  const when = handoverOf(order);
  if (when.open) return tSettings("time_coordinated");
  const { from, until } = rangeEnds(when.start, when.end);
  return `${from}–${until}`;
}

/** «תזכורת בוואטסאפ»: wa.me to her number with the ready text (MEH-4202). */
function ReminderLink(/** @type {{ order: any }} */ { order }) {
  const t = useTranslations("dashboard.producer.orders.day.reminder");
  const locale = useLocale();
  const today = useIsraelToday();
  const text = reminderText(order, { today, locale, t: (key, values) => t(key, values) });
  return (
    <Link
      href={getWhatsAppHref(order.customer_phone, text)}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1.5 min-h-touch text-sm font-semibold no-underline"
      data-testid="order-day-reminder"
    >
      <WhatsappLogo size={16} aria-hidden="true" />
      {t("label")}
    </Link>
  );
}

/**
 * MEH-4299: an empty box to tick by hand on the printed day sheet («ready»,
 * «packed»). Paper only: on screen the row has its own actions.
 * @param {{ className?: string }} props
 */
export function PrintCheckbox({ className = "" }) {
  return (
    <span
      aria-hidden="true"
      data-testid="order-day-checkbox"
      className={`hidden print:block w-5 h-5 shrink-0 ${surfaceLook("white", "field", "strong")} ${className}`}
    />
  );
}

/** @param {{ order: any }} props */
export default function OrderDayRow({ order }) {
  const t = useTranslations("dashboard.producer.orders.card");
  const weighed = useWeighedLine();
  const tPaid = useTranslations("dashboard.producer.orders.paid");
  const tStatus = useTranslations("order_status");
  // MEH-4876: at the door is the person the gift is for, not the one who ordered.
  const who = order.gift?.recipient_name ?? order.customer_name;
  const digits = order.gift?.recipient_phone ?? order.customer_phone;
  const phone = order.gift ? giftPhoneText(digits) : localPhone(digits);
  const call = digits ? telHref(`+${digits}`) : null;
  return (
    <li className="relative py-3 print:ps-9 space-y-1 break-inside-avoid" data-testid="order-day-row">
      <PrintCheckbox className="absolute start-0 top-3.5" />
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-semibold text-text">{who}</span>
        {digits && <span className="text-sm text-fg-muted" dir="ltr">{phone}</span>}
      </div>
      <p className="text-xs text-fg-muted">
        <SlotText order={order} />
        {isOwed(order) && (
          <span className="ms-2" data-testid="order-day-owed">
            <Badge size="sm">{tPaid("unpaid")}</Badge>
            {/* MEH-4186: whoever hands it over (the driver, a pickup host) knows how much to collect: what is left after a logged deposit (MEH-4467). */}
            {!order.gift && <span className="ms-2 font-medium text-text" data-testid="order-day-to-pay">{t("total", { total: shekelsText(leftAgorot(order)) })}</span>}
            {/* A weighed order is not final until weighed: say so, as the order card does. */}
            {!order.gift && order.has_estimate && (order.final_total_agorot ?? null) === null && (
              <span className="ms-2" data-testid="order-day-estimate">{t(estimateKind(order.items) === "range" ? "estimate_range" : "estimate")}</span>
            )}
          </span>
        )}
      </p>
      {/* MEH-4389: a custom request has no lines; the sheet says what it is. */}
      {order.is_custom && <p className="text-sm font-medium text-text" data-testid="order-day-custom">{t("custom_guests", { guests: order.guests ?? 0 })}</p>}
      <ul className="text-sm text-text">
        {order.items.map((/** @type {any} */ line, /** @type {number} */ index) => (
          <li key={`${line.name}-${index}`}>
            {weighed({ ...line, name: isolate(orderLineName(line)) }) ?? t("line", { qty: line.qty, name: isolate(orderLineName(line)) })}
            {line.note && <span className="block text-xs text-fg-muted">{tStatus("line_note", { note: isolate(line.note) })}</span>}
          </li>
        ))}
      </ul>
      {order.note && <p className="text-sm text-fg-muted">{t(order.is_custom ? "custom_note" : "note", { note: isolate(order.note) })}</p>}
      <RunsOutLine order={order} />
      <GiftFacts order={order} named />
      {order.fulfilment !== "pickup" && <DeliveryWhere order={order} />}
      {call && (
        <div className="print:hidden flex flex-wrap gap-x-4">
          <ExternalLink
            href={call}
            className="print:hidden inline-flex items-center gap-1.5 min-h-touch text-sm font-semibold text-primary focus-ring rounded-sm"
            data-testid="order-day-call"
          >
            <Phone size={16} aria-hidden="true" />
            {t("phone")}
          </ExternalLink>
          {order.source === "owner" && <ReminderLink order={order} />}
        </div>
      )}
    </li>
  );
}
