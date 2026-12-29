// @ts-check
"use client";

/**
 * Module:   OrderShabbatReminder
 * Purpose:  MEH-4871 — «תזכורת להזמין לשבת» on the buyer's order page, closed
 *           by default, after an order for Friday or Saturday: she picks a
 *           day and downloads a calendar entry that repeats every week and
 *           links to the business page.
 * Touches:  GET /producers/{id}, shared with OrderBusinessLinks (one request).
 *           Nothing is stored or sent: the entry lives in her calendar.
 * Does NOT: promise that the day is early enough for the business (the site
 *           does not know that for most), or place an order. Hidden when the
 *           order already repeats by itself: OrderRepeatBlock.jsx takes the
 *           same place on the page.
 * Related:  lib/shabbat-reminder.js (which orders, which date),
 *           lib/event-ics.js buildWeeklyIcs (the file)
 * History:  MEH-4871 (creation, 26/12/2026; an email was dropped for it)
 */

import { useState } from "react";
import { CalendarPlus } from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";

import { getPathname } from "@/i18n/navigation";
import Button from "@/components/ui/Button";
import DisclosureRow from "@/components/ui/DisclosureRow";
import PillChoice from "@/components/ui/PillChoice";
import { trackEvent } from "@/lib/analytics";
import { isolate } from "@/lib/bidi";
import { SITE_URL } from "@/lib/env";
import { buildWeeklyIcs, downloadIcsText } from "@/lib/event-ics";
import { dayLabel, handoverOf } from "@/lib/product-orders";
import { producerPath } from "@/lib/producer-path";
import { firstReminderDate, offersShabbatReminder, REMINDER_MINUTES, REMINDER_TIME, REMINDER_WEEKDAYS } from "@/lib/shabbat-reminder";
import { useNow } from "@/lib/use-israel-today";

import { useOrderBusiness } from "./OrderBusinessLinks";

/** @param {{ order: any }} props */
export default function OrderShabbatReminder({ order }) {
  const t = useTranslations("order_status.shabbat_reminder");
  const tDays = useTranslations("product_weekdays");
  const locale = useLocale();
  const now = useNow();
  const { data: business } = useOrderBusiness(order.producer_id);
  const [day, setDay] = useState("");
  const [saved, setSaved] = useState(false);
  const path = producerPath(business);
  if (!path || !offersShabbatReminder(order)) return null;

  const names = tDays("days_long").split(",");
  const dateFrom = (/** @type {Date} */ at) => firstReminderDate(Number(day), handoverOf(order).start, at);
  const add = () => {
    // The clock of the tap, not of the render: a page left open past the hour.
    const date = dateFrom(new Date());
    downloadIcsText(
      buildWeeklyIcs({
        // With the date: a calendar may ignore a second file under a known UID,
        // so another day, or the same one after a deletion, would not be added.
        uid: `shabbat-${order.producer_id}-${date}`,
        date,
        time: REMINDER_TIME,
        minutes: REMINDER_MINUTES,
        title: t("entry_title", { business_name: business.name }),
        description: t("entry_body", { business_name: business.name }),
        // The public page, never this order's address: it opens with a secret.
        // Through URL, because an old Hebrew slug is not a legal address raw.
        url: new URL(getPathname({ href: path, locale }), SITE_URL).href,
      }),
      "shabbat-reminder.ics",
    );
    trackEvent("order_shabbat_reminder_added", { weekday: Number(day) });
    setSaved(true);
  };
  return (
    <DisclosureRow label={t("title")} look="card" testId="order-shabbat-reminder">
      <div className="space-y-4">
        <p>{t("body", { business_name: isolate(business.name) })}</p>
        <div className="space-y-2">
          <PillChoice
            label={t("day_label")}
            value={day}
            options={REMINDER_WEEKDAYS.map((n) => ({ value: String(n), label: names[n] }))}
            onChange={(value) => {
              setDay(value);
              setSaved(false);
            }}
            testId="shabbat-reminder-days"
          />
          <p className="text-sm text-fg-muted">{t("day_hint")}</p>
        </div>
        {day && (
          <div className="space-y-3">
            <p data-testid="shabbat-reminder-first">
              {t("first", { date: dayLabel(`${dateFrom(now)}T12:00:00Z`, locale), time: REMINDER_TIME })}
            </p>
            <Button variant="outlined" leadingIcon={<CalendarPlus size={18} aria-hidden="true" />} onClick={add} data-testid="shabbat-reminder-add">
              {t("add")}
            </Button>
          </div>
        )}
        <p role="status" className="text-sm text-text empty:hidden" data-testid="shabbat-reminder-saved">{saved ? t("saved") : ""}</p>
      </div>
    </DisclosureRow>
  );
}
