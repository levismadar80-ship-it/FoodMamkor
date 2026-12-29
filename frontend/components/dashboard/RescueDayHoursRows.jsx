// @ts-check
"use client";
/**
 * Module:   RescueDayHoursRows
 * Purpose:  «יום עם שעות או כמות אחרות» in the weekly surprise-bag form:
 *           weekdays whose pickup window or number of bags differs from the
 *           routine's line (TGTG's Schedule tab sets them per weekday).
 * Does NOT: save. Only days picked in the form can be added; a day taken off
 *           the form drops its row.
 * Related:  components/dashboard/RescueRoutineEditor.jsx · lib/rescue-routine.js
 * History:  MEH-4480 (taken out of RescueScheduleForm.jsx).
 */
import { useId } from "react";
import { useTranslations } from "next-intl";
import FieldHelpLabel from "@/components/FieldHelpLabel";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import TimeOfDaySelect from "@/components/ui/TimeOfDaySelect";
import SmallTitle from "@/components/ui/SmallTitle";
import { RESCUE_MAX_QTY } from "@/lib/rescue";

/** @typedef {import("@/lib/rescue-routine").Draft} Draft */
/** @typedef {import("@/lib/rescue-routine").DayHours} DayHours */

/** @param {{ draft: Draft, set: (patch: Partial<Draft>) => void }} props */
export default function RescueDayHoursRows({ draft, set }) {
  const t = useTranslations("rescue.schedule");
  const tw = useTranslations("product_weekdays");
  const id = useId();
  const longDays = tw("days_long").split(",");
  const shown = draft.day_hours.filter((d) => (draft.weekdays & d.weekday) !== 0);
  const free = longDays.map((_, i) => 1 << i).filter((bit) => (draft.weekdays & bit) !== 0 && !shown.some((d) => d.weekday === bit));
  const without = (/** @type {number} */ bit) => draft.day_hours.filter((d) => d.weekday !== bit);
  const patchRow = (/** @type {number} */ bit, /** @type {Partial<DayHours>} */ patch) =>
    set({ day_hours: draft.day_hours.map((d) => (d.weekday === bit ? { ...d, ...patch } : d)) });
  const add = (/** @type {number} */ bit) =>
    set({
      day_hours: [...without(bit), { weekday: bit, pickup_start: draft.pickup_start, pickup_end: draft.pickup_end, qty: draft.qty }].sort((a, b) => a.weekday - b.weekday),
    });
  if (draft.weekdays === 0) return null;

  return (
    <div className="space-y-3" role="group" aria-labelledby={id} data-testid="rescue-day-hours">
      <FieldHelpLabel labelId={id} label={t("day_hours_title")} help={t("day_hours_help")} testId="rescue-day-hours-help" />
      {shown.map((d) => (
        <DayHoursRow key={d.weekday} row={d} name={longDays[Math.log2(d.weekday)]} onChange={(patch) => patchRow(d.weekday, patch)} onRemove={() => set({ day_hours: without(d.weekday) })} />
      ))}
      {free.length > 0 && (
        <Select label={t("day_hours_add")} size="md" value="" onChange={(/** @type {any} */ e) => e.target.value && add(Number(e.target.value))} data-testid="rescue-day-hours-add">
          <option value="">{t("day_hours_pick")}</option>
          {free.map((bit) => (
            <option key={bit} value={bit}>{longDays[Math.log2(bit)]}</option>
          ))}
        </Select>
      )}
    </div>
  );
}

/** @param {{ row: DayHours, name: string, onChange: (patch: Partial<DayHours>) => void, onRemove: () => void }} props */
function DayHoursRow({ row, name, onChange, onRemove }) {
  const t = useTranslations("rescue.schedule");
  const tf = useTranslations("rescue.dashboard.field");
  const nameId = useId();
  return (
    <div role="group" aria-labelledby={nameId} className="space-y-2 rounded-md border border-border px-3 py-3" data-testid="rescue-day-hours-row">
      <div className="flex items-center justify-between gap-2">
        <SmallTitle id={nameId}>{name}</SmallTitle>
        <Button variant="text" size="sm" aria-label={`${t("day_hours_remove")} ${name}`} onClick={onRemove} data-testid="rescue-day-hours-remove" className="underline">
          {t("day_hours_remove")}
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="text-sm min-w-0" role="group" aria-label={`${name} ${tf("from")}`}>
          <span>{tf("from")}</span>
          <TimeOfDaySelect value={row.pickup_start} onChange={(v) => onChange({ pickup_start: v })} hourLabel={tf("from_hour")} minuteLabel={tf("from_minute")} testId="rescue-day-hours-from" className="mt-1" />
        </div>
        <div className="text-sm min-w-0" role="group" aria-label={`${name} ${tf("to")}`}>
          <span>{tf("to")}</span>
          <TimeOfDaySelect value={row.pickup_end} onChange={(v) => onChange({ pickup_end: v })} hourLabel={tf("to_hour")} minuteLabel={tf("to_minute")} testId="rescue-day-hours-to" className="mt-1" />
        </div>
      </div>
      <Input label={tf("qty")} type="number" inputMode="numeric" min={1} max={RESCUE_MAX_QTY} value={row.qty} onChange={(e) => onChange({ qty: e.target.value })} data-testid="rescue-day-hours-qty" />
    </div>
  );
}
