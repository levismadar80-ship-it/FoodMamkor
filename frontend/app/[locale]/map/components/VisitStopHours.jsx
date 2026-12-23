// @ts-check
"use client";

/**
 * Module:   VisitStopHours
 * Purpose:  When a stop of the visit route can be visited (MEH-4784, Sapir
 *           23/12): its weekly hours in one line, because the visit may be on
 *           any day, not «open now».
 * Does NOT: fetch, or decide which hours count for the point
 *           (lib/store-open-status.js visitHoursFor).
 * States:   on vacation / not open yet → that, never the usual hours. By
 *           arrangement → so it says, with the hours when there are some. No
 *           hours on the site for this place → says so. The business not read yet, or the
 *           read failed → nothing, never a guess.
 * History:  MEH-4784 (creation).
 */
import { Fragment } from "react";
import { useLocale, useTranslations } from "next-intl";

import { getOpeningSoonDate, getVacationReturnDate } from "@/app/[locale]/producer/[id]/lib/producer-format";
import HoursText from "@/components/HoursText";
import { isOnVacation } from "@/lib/availability";
import { resolveStoreHours } from "@/lib/hours";
import { visitHoursFor } from "@/lib/store-open-status";
import { humanTime } from "@/lib/time-format";
import useIsraelToday from "@/lib/use-israel-today";
import { weekHoursText } from "@/lib/week-hours-text";
import { isPickupPoint } from "./MapPickupPointPanel";

/** @param {any} producer @param {any} location @param {{ t: any, locale: string, today: string }} ctx */
function visitHoursLine(producer, location, { t, locale, today }) {
  if (isOnVacation(producer)) {
    const date = getVacationReturnDate(producer, locale);
    return date ? t("producer.detail.header.status.vacation", { date }) : t("producer.detail.header.status.vacation_no_date");
  }
  const opening = getOpeningSoonDate(producer, locale, today);
  if (opening) return t("producer.detail.header.status.opening_soon", { date: opening });
  // visitHoursFor gives none for «by arrangement», which is no «open now»; a
  // plan needs both, as the business page shows them.
  if (producer.by_arrangement && producer.has_physical_location !== false && !isPickupPoint(location)) {
    const raw = resolveStoreHours(producer);
    return [t("producer.detail.hours.label_visit_arranged"), raw && weekHoursText(raw, t, humanTime)].filter(Boolean).join(" · ");
  }
  // visitHoursFor reads a second branch as the shop's hours; its own count here.
  const branch = location.is_primary === false && !isPickupPoint(location);
  const raw = branch ? location.opening_hours?.trim() : visitHoursFor(producer, location);
  if (raw) return weekHoursText(raw, t, humanTime);
  // The page does say something this line does not read.
  if (location.pickup_days?.length || producer.extra_hours?.length) return "";
  return t("map.route.no_hours");
}

/** @param {{ live?: { producer: any, location: any } }} props */
export default function VisitStopHours({ live }) {
  const t = useTranslations();
  const locale = useLocale();
  const today = useIsraelToday();
  if (!live) return null;
  const line = visitHoursLine(live.producer, live.location, { t, locale, today });
  if (!line) return null;
  const parts = line.split(" · ");
  return (
    <p className="pb-1 text-xs text-fg-muted" data-testid="map-route-hours">
      {parts.map((part, i) => (
        // One piece per span, so a line never breaks between a day and its hours.
        <Fragment key={part}>
          {i > 0 && " "}
          <span className="inline-block"><HoursText text={i < parts.length - 1 ? `${part} ·` : part} /></span>
        </Fragment>
      ))}
    </p>
  );
}
