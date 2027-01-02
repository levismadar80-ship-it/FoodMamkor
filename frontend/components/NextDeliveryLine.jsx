// @ts-check
"use client";
/**
 * Module:   NextDeliveryLine
 * Purpose:  «המשלוח הבא: יום שלישי 24.11» under a delivery day heading, and
 *           «המשלוח הבא לחיפה: …» under the «מגיעים אלייך?» answer (MEH-3485).
 * Does NOT: decide the date — lib/next-delivery.js does, from the city's days,
 *           the order window and the vacation state.
 * Related:  components/DeliveryBlock.jsx, components/DeliveryChecker.jsx.
 * History:  MEH-3485 (creation); MEH-3512 (`cutoff` — a pickup point's own
 *           «מזמינים עד» — and `pickup`, which says «האיסוף הבא»);
 *           useDayNamedByNext (Sapir 27/12: one day is said once).
 */
import { useNow } from "@/lib/use-israel-today";
import { DELIVERY_DAYS } from "@/lib/delivery-days";
import { useLocale, useTranslations } from "next-intl";
import { awayOf, nextDeliveryDate } from "@/lib/next-delivery";
import { isOnVacation } from "@/lib/availability";
import { formatDate } from "@/lib/format-date";
import { useCityLabel } from "@/lib/place-names-context";
import { isDefaultLocale } from "@/i18n/languages";
import HoursText from "@/components/HoursText";
import { DAY_KEYS } from "@/lib/weekday-keys";


/**
 * next-intl's locale, so the server and the browser print the same date
 * (MEH-4157: `document` is not there on the server). Many unit tests mock
 * next-intl without a provider, where useLocale throws: they fall back to the
 * page's own <html lang>, as this file did before.
 */
function usePageLocale() {
  try {
    return useLocale();
  } catch {
    return (typeof document !== "undefined" && document.documentElement.lang) || "he";
  }
}

/** «יום שלישי» for a day index, Sunday = 0. */
export function useWeekdayName() {
  const tWeekdays = useTranslations("opening_hours.weekdays");
  return (/** @type {number} */ dayIndex) => tWeekdays(DAY_KEYS[dayIndex]);
}

/**
 * «יום שלישי 24.11» for a next date. Shared with the handover choice before
 * WhatsApp (components/HandoverChooser.jsx), so the page and the choice name
 * the same day the same way. Call after mount: it reads the page's <html lang>.
 * @returns {(next: { date: string, dayIndex: number }) => string}
 */
export function useNextDateText() {
  const dayName = useWeekdayName();
  const locale = usePageLocale();
  return (/** @type {{ date: string, dayIndex: number }} */ next) => {
    // «24.11» in Hebrew; English spells the month («November 24»), since en-US
    // «11/24» reads the other way round to most of the world.
    const style = isDefaultLocale(locale) ? "dayMonthShort" : "dayMonth";
    return `${dayName(next.dayIndex)} ${formatDate(next.date, locale, style)}`;
  };
}

/**
 * The date the line prints, or null for no line.
 * @param {{ days?: string[] | null, producer?: any,
 *   cutoff?: { dayIndex: number, close: string } | null,
 *   upcoming?: import("@/lib/next-delivery").UpcomingDate[] | null }} args
 */
export function useNextDate({ days, producer = null, cutoff = null, upcoming = null }) {
  // Clock-derived: `now` is the page's render moment while hydrating and the
  // visitor's clock after (useNow), so the line is in the server HTML instead
  // of arriving after the paint (MEH-4452 follow-up).
  const now = useNow();
  return nextDeliveryDate({
    now,
    days,
    orderWindow: producer?.order_window,
    cutoff,
    onVacation: isOnVacation(producer),
    upcoming,
    ...awayOf(producer, now),
  });
}

/**
 * True when the line under it already names the only day there is («איסוף
 * ביום חמישי» right above «האיסוף הבא: יום חמישי 31.12»), so the plain day is
 * left out. Several days, or no next date (vacation), keep the plain days.
 * @param {Parameters<typeof useNextDate>[0]} args the props the line gets
 */
export function useDayNamedByNext(args) {
  const next = useNextDate(args);
  return args.days?.length === 1 && next?.dayIndex === DELIVERY_DAYS.indexOf(args.days[0]);
}

/**
 * @param {{ days?: string[] | null, producer?: any, city?: string | null,
 *   cutoff?: { dayIndex: number, close: string } | null, pickup?: boolean,
 *   upcoming?: import("@/lib/next-delivery").UpcomingDate[] | null,
 *   className?: string, textClass?: string,
 *   rangesForDay?: ((dayIndex: number) => string) | null }} props
 * `rangesForDay`: the hours of that day («17:00–19:00»), said after the date on
 * the same line (the map's picked card, Sapir 1/1/2027 option A).
 */
export default function NextDeliveryLine({
  days,
  producer = null,
  city = null,
  cutoff = null,
  // MEH-4166: the server's dates for this row, when the payload has them.
  upcoming = null,
  pickup = false,
  className = "",
  // Size and colour, replaced whole (two font sizes in one class list resolve
  // by stylesheet order, not by the order written).
  textClass = "text-sm text-fg-muted",
  rangesForDay = null,
}) {
  const t = useTranslations("group_buys.delivery");
  const cityLabel = useCityLabel();
  const dateText = useNextDateText();
  const next = useNextDate({ days, producer, cutoff, upcoming });
  if (!next) return null;
  const ranges = rangesForDay?.(next.dayIndex);
  const date = ranges ? dateText(next) + ", " : dateText(next);
  return (
    <p className={`${textClass} ${className}`} data-testid="next-delivery">
      {pickup
        ? t("next_pickup", { date })
        : city
          ? t("next_delivery_city", { city: cityLabel(city), date })
          : t("next_delivery", { date })}
      {ranges && <HoursText text={ranges} />}
    </p>
  );
}
