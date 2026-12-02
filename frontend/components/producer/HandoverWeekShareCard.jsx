// @ts-check
"use client";

/**
 * Module:   HandoverWeekShareCard
 * Purpose:  «לשתף את הימים הקרובים» on the share screen: a ready message with
 *           the next pickup and delivery date of each point and zone, the
 *           order cutoff and the page link, for a business that takes orders
 *           on WhatsApp (a business with site orders has «מה יש השבוע»).
 * Touches:  nothing on the server: the business from GET /producers/me.
 * Does NOT: send anything itself (ShareActions opens WhatsApp or copies), or
 *           compute a date (lib/handover-options.js).
 * Related:  lib/handover-week-share.js (the text),
 *           components/dashboard/orders/OrderWeekShareCard.jsx (the site-order
 *           twin, whose ShareActions this reuses).
 * History:  delivery days and pickup points, stage 1 (02/12/2026).
 */

import { useMemo } from "react";
import { useTranslations } from "next-intl";

import Heading from "@/components/ui/Heading";
import { ShareActions } from "@/components/dashboard/orders/OrderWeekShareCard";
import { useNextDateText } from "@/components/NextDeliveryLine";
import { handoverOptions } from "@/lib/handover-options";
import { useNow } from "@/lib/use-israel-today";
import { handoverWeekText } from "@/lib/handover-week-share";
import { getSingleOrderCutoff } from "@/lib/order-window-status";
import { SITE_URL } from "@/lib/env";
import { producerPath } from "@/lib/producer-path";

const WEEKDAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** @param {{ business: any }} props — GET /producers/me */
export default function HandoverWeekShareCard({ business }) {
  const t = useTranslations("dashboard.producer.days_share");
  const tMsg = useTranslations("dashboard.producer.days_share.message");
  const tWeekdays = useTranslations("opening_hours.weekdays");
  const dateText = useNextDateText();
  // "Now" from useNow: the render time on the server and while hydrating.
  const now = useNow();
  const options = useMemo(() => handoverOptions(business, { now }), [business, now]);

  const path = business ? producerPath(business) : null;
  if (!business?.name || !path || business.takes_site_orders || options.length === 0) return null;
  const text = handoverWeekText({
    options,
    name: business.name,
    url: `${SITE_URL}${path}`,
    t: tMsg,
    dateText,
    dayName: (i) => tWeekdays(WEEKDAY_KEYS[i]),
    fallbackCutoff: getSingleOrderCutoff(business.order_window),
  });
  return (
    <section
      className="rounded-lg border border-border bg-surface p-4 space-y-3"
      aria-labelledby="days-share-title"
      data-testid="days-share"
    >
      <Heading level={2} variant="sans" id="days-share-title" className="!text-base">{t("title")}</Heading>
      {text ? (
        <>
          <p className="text-sm text-fg-muted">{t("intro")}</p>
          <p
            className="whitespace-pre-line [overflow-wrap:anywhere] rounded-md bg-background p-3 text-sm text-text"
            data-testid="days-share-text"
          >
            {text}
          </p>
          <ShareActions text={text} />
        </>
      ) : (
        <p className="text-sm text-fg-muted" data-testid="days-share-empty">{t("empty")}</p>
      )}
    </section>
  );
}
