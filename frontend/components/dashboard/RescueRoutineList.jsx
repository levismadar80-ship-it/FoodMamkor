// @ts-check
"use client";
/**
 * Module:   RescueRoutineList
 * Purpose:  The weekly surprise-bag schedules of a business with several
 *           pickup points: one card per schedule, naming the points that hold
 *           it, and one card for the points that have none yet.
 * Does NOT: group (lib/rescue-routine.js) or edit (RescueRoutineEditor.jsx).
 * Related:  components/dashboard/RescueScheduleForm.jsx (the host)
 * History:  MEH-4480 (creation; Sapir picked the mockup 23/12).
 */
import { LABEL, surfaceLook } from "@/components/ui/surface-look";
import { AddButton } from "@/components/ui/ActionButton";
import { useTranslations } from "next-intl";
import { RESCUE_CARD } from "@/components/dashboard/RescueTodayCard";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Heading from "@/components/ui/Heading";
import { formatAgorot } from "@/lib/money";
import { EVERY_DAY, placeOf, pointId } from "@/lib/rescue-routine";

/** «שני, רביעי» of a mask, or «כל יום». @returns {(mask: number) => string} */
export function useDaysText() {
  const t = useTranslations("rescue.schedule");
  const longDays = useTranslations("product_weekdays")("days_long").split(",");
  return (mask) => (mask === EVERY_DAY ? t("every_day") : longDays.filter((_, i) => mask & (1 << i)).join(", "));
}

/** @param {{ groups: import("@/lib/rescue-routine").RoutineGroup[], empty: any[], busy: boolean, onEdit: (rows: any[], origin: any[]) => void }} props busy: a form is being saved; onEdit: open the form for these points; origin: those of them that hold the schedule */
export default function RescueRoutineList({ groups, empty, busy, onEdit }) {
  const t = useTranslations("rescue.schedule");
  return (
    <>
      {groups.map((group) => (
        <RoutineCard key={pointId(group.rows[0])} group={group} busy={busy} onEdit={() => onEdit(group.rows, group.rows)} />
      ))}
      {empty.length > 0 && (
        <section className={`${RESCUE_CARD} space-y-3`} data-testid="rescue-schedule-empty">
          <Heading level={2} size={3}>{t("empty_title")}</Heading>
          <PlaceTags rows={empty} />
          <AddButton busy={busy} onClick={() => onEdit(empty, [])} data-points={empty.map(pointId).join(" ")} data-testid="rescue-schedule-add">{t("add")}</AddButton>
        </section>
      )}
    </>
  );
}

/** @param {{ group: import("@/lib/rescue-routine").RoutineGroup, busy: boolean, onEdit: () => void }} props */
function RoutineCard({ group, busy, onEdit }) {
  const t = useTranslations("rescue.schedule");
  const daysText = useDaysText();
  const { rows, schedule } = group;
  const price = formatAgorot(schedule.price_agorot);
  return (
    <section className={`${RESCUE_CARD} space-y-3`} data-testid="rescue-schedule-group">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <Heading level={2} size={3} className="flex flex-wrap items-center gap-2">
            <span>{daysText(schedule.weekdays)}</span>
            {schedule.paused && <Badge data-testid="rescue-schedule-paused-mark">{t("paused_mark")}</Badge>}
          </Heading>
          <p className="text-sm text-fg-muted">
            <WindowAndBags line={schedule} each={rows.length > 1} /> · <span className="whitespace-nowrap">{t("per_bag", { price })}</span>
          </p>
          {(schedule.day_hours || []).map((/** @type {any} */ d) => (
            <p key={d.weekday} className="text-sm text-fg-muted" data-testid="rescue-schedule-group-day">
              {daysText(d.weekday)}: <WindowAndBags line={d} each={rows.length > 1} />
            </p>
          ))}
        </div>
        <Button variant="text" size="sm" busy={busy} onClick={onEdit} aria-label={t("edit_label", { places: rows.map(placeOf).join(", ") })} data-points={rows.map(pointId).join(" ")} data-testid="rescue-schedule-edit" className="shrink-0 text-link">
          {t("edit")}
        </Button>
      </div>
      <PlaceTags rows={rows} filled />
    </section>
  );
}

/** «18:00–20:00 · 4 סלים בכל נקודה». @param {{ line: any, each: boolean }} props */
function WindowAndBags({ line, each }) {
  const t = useTranslations("rescue.schedule");
  const tDash = useTranslations("rescue.dashboard");
  const values = { qty: line.qty };
  return (
    <>
      <bdi dir="ltr">{line.pickup_start}–{line.pickup_end}</bdi> · {each ? t("bags_each", values) : tDash("qty", values)}
    </>
  );
}

/** @param {{ rows: any[], filled?: boolean }} props */
function PlaceTags({ rows, filled = false }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {rows.map((row) => (
        <li key={pointId(row)} className={`text-text ${LABEL.md} ${filled ? surfaceLook("green", "round", "none") : surfaceLook("line", "round")}`}>{placeOf(row)}</li>
      ))}
    </ul>
  );
}
