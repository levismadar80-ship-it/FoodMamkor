// @ts-check
"use client";
/**
 * Module:   RescueRoutinePoints
 * Purpose:  «באילו נקודות» in the weekly surprise-bag form: the pickup points
 *           as checkboxes, and before the save, whose schedule it replaces and
 *           whose it removes.
 * Does NOT: hold the picks or send anything (RescueRoutineEditor.jsx).
 * Related:  lib/rescue-routine.js `savePlan`
 * History:  MEH-4480 (creation).
 */
import { useId } from "react";
import { useTranslations } from "next-intl";
import { useDaysText } from "@/components/dashboard/RescueRoutineList";
import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import SmallTitle from "@/components/ui/SmallTitle";
import Divided from "@/components/ui/Divided";
import { placeOf, pointId } from "@/lib/rescue-routine";

const names = (/** @type {any[]} */ rows) => rows.map(placeOf).join(", ");

/** @param {{ rows: any[], origin: string[], ticked: string[], onTicked: (ids: string[]) => void, plan: ReturnType<typeof import("@/lib/rescue-routine").savePlan> }} props */
export default function RescueRoutinePoints({ rows, origin, ticked, onTicked, plan }) {
  const t = useTranslations("rescue.schedule");
  const daysText = useDaysText();
  const id = useId();
  const toggle = (/** @type {string} */ point) => onTicked(ticked.includes(point) ? ticked.filter((x) => x !== point) : [...ticked, point]);
  return (
    <Divided role="group" aria-labelledby={id} className="space-y-2" data-testid="rescue-schedule-points">
      <div className="flex min-h-touch items-center justify-between gap-3">
        <SmallTitle id={id}>{t("points_label")}</SmallTitle>
        {ticked.length < rows.length && (
          <Button variant="text" size="sm" onClick={() => onTicked(rows.map(pointId))} data-testid="rescue-schedule-points-all" className="underline">{t("points_all")}</Button>
        )}
      </div>
      <ul>
        {rows.map((row) => {
          const point = pointId(row);
          const other = row.schedule && !origin.includes(point);
          return (
            <li key={point}>
              <Checkbox className="flex items-center gap-3" checked={ticked.includes(point)} onChange={() => toggle(point)} data-testid="rescue-schedule-point-pick">
                <span>
                  {placeOf(row)}
                  {other && <span className="block text-fg-muted">{t("point_has", { days: daysText(row.schedule.weekdays) })}</span>}
                </span>
              </Checkbox>
            </li>
          );
        })}
      </ul>
      {ticked.length === 0 && <p className="text-sm text-fg-muted" data-testid="rescue-schedule-points-none">{t("points_none")}</p>}
      {ticked.length > 0 && plan.replaced.length > 0 && <Warning testId="rescue-schedule-replaces">{t("replaces", { places: names(plan.replaced) })}</Warning>}
      {ticked.length > 0 && plan.drop.length > 0 && <Warning testId="rescue-schedule-drops">{t("drops", { places: names(plan.drop) })}</Warning>}
      {plan.stops.length > 0 && <Warning testId="rescue-schedule-stops">{t("stops", { places: names(plan.stops) })}</Warning>}
      {plan.starts.length > 0 && <Warning testId="rescue-schedule-starts">{t("starts", { places: names(plan.starts) })}</Warning>}
    </Divided>
  );
}

/** @param {{ testId: string, children: import("react").ReactNode }} props */
function Warning({ testId, children }) {
  return <p role="status" className="rounded-md border border-warning-200 bg-warning-50 px-3 py-2 text-sm text-text" data-testid={testId}>{children}</p>;
}
