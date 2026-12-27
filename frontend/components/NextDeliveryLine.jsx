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
 *           «מזמינים עד» — and `pickup`, which says «האיסוף הבא»).
 */
import { useNow } from "@/lib/use-israel-today";
import { useLocale, useTranslations } from "next-intl";
import { nextDeliveryDate } from "@/lib/next-delivery";
import { isOnVacation } from "@/lib/availability";
import { formatDate } from "@/lib/format-date";
import { useCityLabel } from "@/lib/place-names-context";
import { isDefaultLocale } from "@/i18n/languages";

const WEEKDAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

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
  return (/** @type {number} */ dayIndex) => tWeekdays(WEEKDAY_KEYS[dayIndex]);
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
 * @param {{ days?: string[] | null, producer?: any, city?: string | null,
 *   cutoff?: { dayIndex: number, close: string } | null, pickup?: boolean,
 *   upcoming?: import("@/lib/next-delivery").UpcomingDate[] | null,
 *   className?: string, textClass?: string }} props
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
}) {
  const t = useTranslations("group_buys.delivery");
  const cityLabel = useCityLabel();
  const dateText = useNextDateText();
  // Clock-derived: `now` is the page's render moment while hydrating and the
  // visitor's clock after (useNow), so the line is in the server HTML instead
  // of arriving after the paint (MEH-4452 follow-up).
  const now = useNow();
  const next = nextDeliveryDate({
    now,
    days,
    orderWindow: producer?.order_window,
    cutoff,
    onVacation: isOnVacation(producer),
    upcoming,
  });
  if (!next) return null;
  const date = dateText(next);
  return (
    <p className={`${textClass} ${className}`} data-testid="next-delivery">
      {pickup
        ? t("next_pickup", { date })
        : city
          ? t("next_delivery_city", { city: cityLabel(city), date })
          : t("next_delivery", { date })}
    </p>
  );
}
