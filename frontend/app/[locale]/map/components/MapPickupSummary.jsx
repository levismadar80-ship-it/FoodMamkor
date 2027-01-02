// @ts-check
"use client";

/**
 * Module:   MapPickupSummary
 * Purpose:  When to collect at the pickup pin she tapped, in the map's picked
 *           card, with each time said once (Sapir 1/1/2027, option A, «איך
 *           הדף הזה נהיה ככה עמוס»): one green line with the next pickup and
 *           that day's hours («האיסוף הבא: יום שלישי 5.1, 17:00–19:00»), one
 *           quiet line with the point's name and the order cutoff, and the
 *           business's own words («הוראות איסוף», its WhatsApp group) behind
 *           «הוראות איסוף», the field's name on the rest of the site.
 * Does NOT: compute the next date (NextDeliveryLine / lib/next-delivery.js), the
 *           business page's pickup row (DeliveryBlock → PickupSchedule, all
 *           lines open), the open-now line (MapPickedCardExtras leaves it out
 *           for a pickup pin: the green line says when), or the nav row
 *           (MapPickupPointPanel).
 * States:   next date + hours for that day → one green line, hours not
 *           repeated; next date, no hours for it → the green line, the week's
 *           hours in the quiet line; no next date (vacation, no days) → days
 *           and hours in the quiet line; several days → the days stay in the
 *           quiet line (the green line names one); no note and no group → no
 *           fold; a group and no note → the group link, no fold.
 * Related:  MapPickupPointPanel.jsx (mounts it), components/PickupSchedule.jsx
 *           (the same fields on the business page), lib/week-hours-text.js.
 */

import { useLocale, useTranslations } from "next-intl";
import { MapPin } from "@phosphor-icons/react";

import HoursText from "@/components/HoursText";
import NextDeliveryLine, { useNextDate } from "@/components/NextDeliveryLine";
import PickupGroupLink from "@/components/PickupGroupLink";
import DisclosureRow from "@/components/ui/DisclosureRow";
import DotFacts from "@/components/ui/DotFacts";
import { daysText } from "@/lib/delivery-days";
import { hebrewLang } from "@/lib/hebrew-lang";
import { parseHours } from "@/lib/hours";
import { cutoffOfRow } from "@/lib/next-delivery";
import { pickupNoteText } from "@/lib/pickup-note-link";
import { humanTime } from "@/lib/time-format";
import { rangesText, weekHoursText } from "@/lib/week-hours-text";
import { DAY_KEYS } from "@/lib/weekday-keys";

/**
 * The quiet line's parts, in order: the point, then what the green line does
 * not say (days, hours), then the cutoff.
 * @param {{ location: any, raw: string, placeName: string | null, next: any, hoursSaid: boolean }} args
 * @param {{ t: any, tRoot: any, tWeekdays: any, locale: string }} tr
 */
function quietParts({ location, raw, placeName, next, hoursSaid }, { t, tRoot, tWeekdays, locale }) {
  const days = (location.pickup_days || []).filter(Boolean);
  const cutoff = cutoffOfRow(location);
  return [
    placeName,
    days.length > 1 || (!next && days.length) ? t("pickup_days", { count: days.length, days: daysText(days, locale) }) : "",
    !hoursSaid && raw ? weekHoursText(raw, tRoot, humanTime) : "",
    cutoff ? t("order_cutoff", { day: tWeekdays(DAY_KEYS[cutoff.dayIndex]), time: cutoff.close }) : "",
  ].filter(Boolean);
}

/** @param {{ location: any, producer: any, placeName?: string | null }} props */
export default function MapPickupSummary({ location, producer, placeName = null }) {
  const locale = useLocale();
  const tRoot = useTranslations();
  const t = useTranslations("group_buys.delivery");
  const tWeekdays = useTranslations("opening_hours.weekdays");
  const days = (location.pickup_days || []).filter(Boolean);
  const cutoff = cutoffOfRow(location);
  const next = useNextDate({ days, producer, cutoff, upcoming: location.upcoming });
  const raw = (location.opening_hours || "").trim(); // guard-ok: the pickup point's own collection hours, as the business page shows them (PickupSchedule); not whether the shop is open
  const hoursMap = parseHours(raw);
  const rangesForDay = (/** @type {number} */ i) => (hoursMap?.[i]?.length ? rangesText(hoursMap[i], humanTime) : "");
  const hoursSaid = Boolean(next && rangesForDay(next.dayIndex));
  const quiet = quietParts({ location, raw, placeName, next, hoursSaid }, { t, tRoot, tWeekdays, locale });
  // MEH-4195: the invite shows as its own link, not inside the note's text.
  const note = pickupNoteText(location.pickup_note, location.pickup_group_url);
  const group = <PickupGroupLink href={location.pickup_group_url} producerId={producer?.id} />;
  return (
    // The card's one line: who the business is above, when to collect below
    // (Sapir 2/1/2027, the first of three pictures).
    <div className="empty:hidden mx-3 mt-0.5 flex flex-col gap-0.5 border-t border-border pt-2.5 pb-1" data-testid="map-pickup-summary">
      {days.length > 0 && (
        <NextDeliveryLine
          days={days}
          producer={producer}
          cutoff={cutoff}
          upcoming={location.upcoming}
          pickup
          rangesForDay={rangesForDay}
          textClass="text-sm font-semibold text-primary"
        />
      )}
      {quiet.length > 0 && (
        <p className="flex items-start gap-1 text-xs text-fg-muted" data-testid="pickup-terms">
          {placeName && <MapPin size={14} weight="fill" className="mt-px shrink-0 text-primary" aria-hidden="true" />}
          <DotFacts
            as="span"
            className="block min-w-0"
            facts={quiet.map((part, i) => (
              <span key={part} data-testid={i === 0 && placeName ? "map-selected-card-location" : undefined}>
                <HoursText text={part} />
              </span>
            ))}
          />
        </p>
      )}
      {note ? (
        <DisclosureRow look="inline" label={t("pickup_note_label")} testId="map-pickup-details" className="text-sm -my-1.5 open:mb-1.5">
          <p className="text-xs text-fg-muted" data-testid="map-pickup-note" lang={hebrewLang(note)}>{note}</p>
          {group}
        </DisclosureRow>
      ) : (
        group
      )}
    </div>
  );
}
