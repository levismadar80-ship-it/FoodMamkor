// @ts-check
"use client";

/**
 * Module:   EventRepeatField
 * Purpose:  «האירוע חוזר כל שבוע» on a NEW event (MEH-4082): a checkbox, and
 *           when ticked, the last date. The server makes one event per week,
 *           same weekday and time, from the event's date to that last date.
 * Does NOT: create anything or own state — EventForm holds `repeat` /
 *           `repeat_until` and sends `repeat_weekly_until`. Not shown on an
 *           edit: each week is its own event, edited on its own.
 * Related:  components/EventForm.jsx, backend/app/routers/events.py
 *           (_repeat_dates: the same 26-week and after-the-date rules).
 * History:  MEH-4082 (creation). Copy approved by Sapir 30/11.
 */

import { useTranslations } from "next-intl";
import Checkbox from "@/components/ui/Checkbox";
import Input from "@/components/ui/Input";

/** The most weeks a repeat may run (backend limits.MAX_EVENT_REPEAT_WEEKS). */
export const MAX_REPEAT_WEEKS = 26;
const DAYS_PER_WEEK = 7;
const MS_PER_DAY = 86400000;

/** Days from `a` to `b`, both "YYYY-MM-DD" (UTC midnight — no DST drift). */
function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / MS_PER_DAY);
}

/**
 * How many events a save makes: 1 + whole weeks to the last date.
 * @param {string} start  event_date
 * @param {string} until  the last date
 */
export function repeatCount(start, until) {
  return Math.floor(daysBetween(start, until) / DAYS_PER_WEEK) + 1;
}

/**
 * The error key for the last date, or null. Mirrors the server's 422s.
 * @param {string} start
 * @param {string} until
 */
export function repeatProblem(start, until) {
  if (!until) return "until_required";
  if (!start) return null; // the date field reports its own error
  const days = daysBetween(start, until);
  if (days <= 0) return "until_after_start";
  if (days > MAX_REPEAT_WEEKS * DAYS_PER_WEEK) return "too_long";
  return null;
}

/**
 * @param {{
 *   repeat: boolean,
 *   until: string,
 *   onRepeatChange: (on: boolean) => void,
 *   onUntilChange: (v: string) => void,
 *   error?: string,
 * }} props
 */
export default function EventRepeatField({ repeat, until, onRepeatChange, onUntilChange, error }) {
  const t = useTranslations("events.form.repeat");
  return (
    <div className="space-y-2" data-testid="event-repeat">
      <Checkbox id="repeat_weekly" checked={repeat} onChange={(e) => onRepeatChange(e.target.checked)} className="text-sm text-text">
        {t("label")}
      </Checkbox>
      {repeat && (
        <Input
          id="repeat_until"
          type="date"
          label={t("until_label")}
          helperText={t("until_hint")}
          value={until}
          onChange={(e) => onUntilChange(e.target.value)}
          error={error}
        />
      )}
    </div>
  );
}
