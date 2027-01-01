// @ts-check
"use client";
/**
 * Module:   PickupSchedule
 * Purpose:  Under a pickup point on the business page: its pickup days
 *           («איסוף ביום שלישי»), its own order cutoff («מקבלים הזמנות עד יום
 *           רביעי 15:00») and the next pickup date («האיסוף הבא: יום חמישי
 *           26.11») — from the point's fields, not from its label (MEH-3512).
 * Does NOT: render the point's name, hours, phone or nav links
 *           (DeliveryBlock.jsx PickupRow does), or compute the date
 *           (lib/next-delivery.js does).
 * Related:  components/NextDeliveryLine.jsx, lib/next-delivery.js cutoffOfRow.
 * History:  MEH-3512 (creation).
 *
 * States: nothing set → renders nothing, so a point saved before the fields
 * reads as it did. Hours, days and cutoff share one «·» line (Sapir 20/11,
 * «עמוס»); days already named by the hours are not repeated, and one day is
 * not repeated above the dated line that names it (Sapir 27/12, «איסוף ביום
 * חמישי מופיע כפול»): with no next date (vacation) the day line stays. A
 * cutoff with no days → no next-pickup line (no date to compute).
 */
import { useLocale, useTranslations } from "next-intl";
import NextDeliveryLine, { useDayNamedByNext } from "@/components/NextDeliveryLine";
import { daysText } from "@/lib/delivery-days";
import { cutoffOfRow } from "@/lib/next-delivery";
import { TERMS_LINE } from "@/components/AreaTermsRow";
import HoursText from "@/components/HoursText";
import { parseHours } from "@/lib/hours";
import { humanTime } from "@/lib/time-format";
import { weekHoursText } from "@/lib/week-hours-text";
import { DELIVERY_DAYS } from "@/lib/delivery-days";

const WEEKDAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/**
 * @param {{ loc: { pickup_days?: string[] | null, order_cutoff_day?: string | null,
 *   order_cutoff_time?: string | null, upcoming?: import("@/lib/next-delivery").UpcomingDate[] | null },
 *   producer?: any, hoursText?: string }} props
 * `hoursText`: the point's stored hours («Tue 17:00-19:00», or Hebrew an owner
 * typed). Shown in the page's words (1/1/2027: the map card showed «Tue» on a
 * Hebrew page), each range isolated left-to-right (HoursText, MEH-2604).
 */
export default function PickupSchedule({ loc, producer = null, hoursText = "" }) {
  const locale = useLocale();
  const tRoot = useTranslations();
  const t = useTranslations("group_buys.delivery");
  const tWeekdays = useTranslations("opening_hours.weekdays");
  const days = (loc.pickup_days || []).filter(Boolean);
  const cutoff = cutoffOfRow(loc);
  const raw = hoursText.trim();
  const shownHours = raw ? weekHoursText(raw, tRoot, humanTime) : "";
  const hours = shownHours ? <HoursText text={shownHours} /> : null;
  // Hours that already name every pickup day («שלישי 17:00-19:00») make
  // «איסוף ביום שלישי» a repeat: the days are left out of the line. Read by
  // day, not by word, so English stored days and /en both count.
  // DELIVERY_DAYS and parseHours both count from Sunday.
  const hourDays = Object.keys(parseHours(raw) ?? {}).map(Number);
  const daysInHours = days.length > 0 && days.every((d) => raw.includes(d) || hourDays.includes(DELIVERY_DAYS.indexOf(d)));
  const dayInNext = useDayNamedByNext({ days, producer, cutoff, upcoming: loc.upcoming });
  const showDays = days.length > 0 && !daysInHours && !dayInNext;
  if (!hours && !showDays && !cutoff && days.length === 0) return null;
  return (
    <>
      {(hours || showDays || cutoff) && (
        <p className={TERMS_LINE} data-testid="pickup-terms">
          {hours && <span data-testid="pickup-hours">{hours}</span>}
          {showDays && (
            <span data-testid="pickup-days">
              {t("pickup_days", { count: days.length, days: daysText(days, locale) })}
            </span>
          )}
          {cutoff && (
            <span data-testid="pickup-cutoff">
              {t("order_cutoff", { day: tWeekdays(WEEKDAY_KEYS[cutoff.dayIndex]), time: cutoff.close })}
            </span>
          )}
        </p>
      )}
      {/* The one line a visitor acts on, so it carries the brand colour. */}
      {days.length > 0 && (
        <NextDeliveryLine
          days={days}
          producer={producer}
          cutoff={cutoff}
          upcoming={loc.upcoming}
          pickup
          className="mt-0.5"
          textClass="text-xs font-medium text-primary"
        />
      )}
    </>
  );
}
