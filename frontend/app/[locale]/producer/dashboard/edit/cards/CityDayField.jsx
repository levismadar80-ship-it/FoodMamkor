// @ts-check
"use client";
/**
 * Module:   CityDayField
 * Purpose:  The delivery day of one city in the delivery card. A business that
 *           takes site orders sets its delivery days once, as hours on the
 *           orders page: here a city only picks among those days, and with a
 *           single delivery day there is nothing to pick, so it is written out.
 * Does NOT: save (DeliveryCard), or change the hours (it says where they are).
 *           A stored day that lost its hours stays an option, and
 *           OrderHoursDays.jsx names it.
 * Related:  DeliveryBulkDay.jsx (the same options for several cities) ·
 *           lib/order-delivery-terms.js dayChoices ·
 *           backend/app/services/producer_detail.py (the page shows a city with
 *           no day of its own on every delivery day).
 * History:  Refs MEH-4821 (creation, out of DeliveryCard.jsx).
 */
import { useTranslations } from "next-intl";
import { useCityLabel, useNamesLocale } from "@/lib/place-names-context";
import { deliveryDayText } from "@/lib/delivery-days";
import { dayChoices, onlyDeliveryDay } from "@/lib/order-delivery-terms";
import Select from "@/components/ui/Select";

/** The options of a day select: no day first, then the days.
 * @param {{ days: readonly string[], fromHours: boolean }} props */
export function DayOptions({ days, fromHours }) {
  const t = useTranslations("dashboard.producer.delivery");
  const namesLocale = useNamesLocale();
  return (
    <>
      <option value="">{t(fromHours ? "day_all_delivery" : "day_arranged")}</option>
      {days.map((d) => (
        <option key={d} value={d}>
          {deliveryDayText(d, namesLocale)}
        </option>
      ))}
    </>
  );
}

/**
 * @param {{ city: string, day: string, stored: string[], hourDays: string[], disabled?: boolean, onChange: (day: string) => void }} props
 *   stored: every day the city keeps, when it has several.
 *   hourDays: the days of the shared delivery hours; empty = any day.
 */
export default function CityDayField({ city, day, stored, hourDays, disabled = false, onChange }) {
  const t = useTranslations("dashboard.producer.delivery");
  const cityLabel = useCityLabel();
  const namesLocale = useNamesLocale();
  const only = onlyDeliveryDay(hourDays, stored);
  if (only) {
    return <span data-testid={`delivery-day-only-${city}`}>{deliveryDayText(only, namesLocale)}</span>;
  }
  return (
    <Select inline size="xs"
      className="max-w-full"
      value={day}
      disabled={disabled}
      aria-label={t("day_select_aria", { city: cityLabel(city) })}
      data-testid={`delivery-day-select-${city}`}
      onChange={(/** @type {any} */ e) => onChange(e.target.value)}
    >
      <DayOptions days={dayChoices(hourDays, stored)} fromHours={hourDays.length > 0} />
    </Select>
  );
}
