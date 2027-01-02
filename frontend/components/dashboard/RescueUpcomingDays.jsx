// @ts-check
"use client";
/**
 * Module:   RescueUpcomingDays
 * Purpose:  The coming two weeks of every running surprise-bag schedule, as
 *           days to skip or bring back, each pickup point under its name.
 * Does NOT: list tomorrow. It is skipped on the bags screen
 *           (RescueScheduleStrip), which also cancels a bag already up.
 * Related:  components/dashboard/RescueScheduleForm.jsx · lib/rescue-routine.js
 * History:  MEH-3703 (inside RescueScheduleForm.jsx) · MEH-4480 (one list for
 *           all the points, closed until asked for).
 */
import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import InlineMessage from "@/components/ui/InlineMessage";
import Pressable from "@/components/ui/Pressable";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { dayMonth, isClosedDay, placeOf, pointId, upcomingDays } from "@/lib/rescue-routine";
import { uiNames } from "@/components/ui/UiNames";

/** @param {{ rows: any[], named: boolean, today: string, onRows: (rows: any[]) => void }} props rows: points whose schedule runs; named: write each point's name */
export default function RescueUpcomingDays({ rows, named, today, onRows }) {
  const t = useTranslations("rescue.schedule");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function toggle(/** @type {any} */ row, /** @type {string} */ day, /** @type {boolean} */ skipped) {
    const url = `/producers/me/rescue/locations/${pointId(row)}/schedule/skips/${day}`;
    setBusy(true);
    setError("");
    try {
      const res = await (skipped ? api.delete(url) : api.put(url));
      onRows([res.data]);
    } catch (err) {
      setError(detailToMessage(err?.response?.data?.detail) || t("save_failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 pb-4 pt-1" data-testid="rescue-schedule-upcoming">
      <p className="text-sm text-fg-muted">{uiNames(t("upcoming_help"))}</p>
      {rows.map((row) => (
        <PointDays key={pointId(row)} row={row} name={named ? placeOf(row) : ""} today={today} busy={busy} onToggle={toggle} />
      ))}
      {rows.some((row) => upcomingDays(row.schedule.weekdays, today).some(({ day }) => isClosedDay(row, day))) && (
        <p className="text-sm text-fg-muted" data-testid="rescue-schedule-upcoming-closed-help">{uiNames(t("day_closed_help"))}</p>
      )}
      {error && <InlineMessage tone="error" data-testid="rescue-schedule-upcoming-error">{error}</InlineMessage>}
    </div>
  );
}

/** @param {{ row: any, name: string, today: string, busy: boolean, onToggle: (row: any, day: string, skipped: boolean) => void }} props */
function PointDays({ row, name, today, busy, onToggle }) {
  const t = useTranslations("rescue.schedule");
  const tw = useTranslations("product_weekdays");
  const id = useId();
  const longDays = tw("days_long").split(",");
  const skips = row.schedule.skip_dates || [];
  return (
    <div role="group" aria-labelledby={name ? id : undefined} aria-label={name ? undefined : t("upcoming_title")} className="space-y-2" data-testid="rescue-schedule-upcoming-point">
      {name && <p id={id} className="text-sm font-medium text-text">{name}</p>}
      <ul className="flex flex-wrap gap-2">
        {upcomingDays(row.schedule.weekdays, today).map(({ day, weekday }) => {
          const skipped = skips.includes(day);
          // Nothing to skip or bring back: the business is closed that day.
          if (isClosedDay(row, day)) {
            return (
              <li key={day} data-testid="rescue-schedule-upcoming-closed" className="flex min-h-touch items-center px-3 py-1 text-sm text-fg-muted">
                {longDays[weekday]} {dayMonth(day)} · {t("day_closed")}
              </li>
            );
          }
          return (
            <li key={day}>
              <Pressable
                busy={busy}
                aria-pressed={skipped}
                onClick={() => onToggle(row, day, skipped)}
                data-testid="rescue-schedule-upcoming-day"
                className={`min-h-touch rounded-md border px-3 py-1 text-sm text-start focus-ring ${skipped ? "border-border bg-surface text-fg-muted" : "border-primary bg-green-50 text-text"}`}
              >
                <span className={skipped ? "line-through" : undefined}>{longDays[weekday]} {dayMonth(day)}</span>
                {skipped && <span className="ms-1">· {t("day_skipped")}</span>}
              </Pressable>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
