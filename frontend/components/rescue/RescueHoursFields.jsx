// @ts-check
/**
 * Module:   RescueHoursFields
 * Purpose:  «From» and «to» of a rescue pickup, two hour-and-minute picks side
 *           by side: the publish form, the weekly routine, a day with hours of
 *           its own. Not <input type="time">, which shows AM/PM on a device set
 *           to English (MEH-3823); min-w-0 keeps each in its column on iOS (MEH-2730).
 * Renders two grid cells: the caller's grid holds the quantity and price too.
 * History:  MEH-4821 (creation, 2/1/2027).
 */
import { useId } from "react";
import { useTranslations } from "next-intl";
import TimeOfDaySelect from "@/components/ui/TimeOfDaySelect";

/** @param {{ from: string, to: string, onFrom: (v: string) => void, onTo: (v: string) => void, testId: string, of?: string }} props `of`: the day these hours are of */
export default function RescueHoursFields({ from, to, onFrom, onTo, testId, of }) {
  const t = useTranslations("rescue.dashboard.field");
  const id = useId();
  const ends = /** @type {const} */ ([["from", from, onFrom], ["to", to, onTo]]);
  return ends.map(([end, value, onChange]) => (
    <div key={end} className="min-w-0 text-sm font-medium" role="group" aria-label={of ? `${of} ${t(end)}` : undefined} aria-labelledby={of ? undefined : `${id}-${end}`}>
      <span id={`${id}-${end}`}>{t(end)}</span>
      <TimeOfDaySelect value={value} onChange={onChange} hourLabel={t(`${end}_hour`)} minuteLabel={t(`${end}_minute`)} testId={`${testId}-${end}`} className="mt-1" />
    </div>
  ));
}
