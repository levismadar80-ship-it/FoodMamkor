// @ts-check
"use client";
/**
 * Module:   RescueHoliday
 * Purpose:  «חג או חופשה» on the weekly surprise-bag page: skip a range of
 *           days at every pickup point in one request, and bring a skipped
 *           range back.
 * Does NOT: skip tomorrow (the bags screen does, and asks when someone
 *           already reserved) or one day at one point (RescueUpcomingDays).
 * Related:  components/dashboard/RescueScheduleForm.jsx · lib/rescue-routine.js
 * History:  MEH-4480 (taken out of RescueScheduleForm.jsx).
 */
import { useState } from "react";
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import DateField from "@/components/ui/DateField";
import InlineMessage from "@/components/ui/InlineMessage";
import SmallTitle from "@/components/ui/SmallTitle";
import Divided from "@/components/ui/Divided";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { SkipMyRangeProducersMeRescueSchedulesSkipRangePutResponse as SkipRangeOut } from "@/lib/generated/api.zod";
import { addDays } from "@/lib/order-date";
import { dayMonth, HOLIDAY_DAYS_AHEAD, HOLIDAY_FIRST_DAY, skippedRuns } from "@/lib/rescue-routine";

/** @param {{ rows: any[], today: string, onRows: (rows: any[]) => void }} props */
export default function RescueHoliday({ rows, today, onRows }) {
  const t = useTranslations("rescue.schedule");
  const min = addDays(today, HOLIDAY_FIRST_DAY);
  const max = addDays(today, HOLIDAY_DAYS_AHEAD);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(/** @type {{ tone: "error" | "success", text: string } | null} */ (null));
  const runs = skippedRuns(rows, today);

  async function send(/** @type {string} */ from, /** @type {string} */ to, /** @type {boolean} */ skip) {
    setBusy(true);
    setNote(null);
    try {
      const res = await api.put("/producers/me/rescue/schedules/skip-range", { start: from, end: to, skip });
      // Rule 19: the shape is checked before it is read.
      const parsed = SkipRangeOut.safeParse(res.data);
      if (!parsed.success) throw new Error("skip-range response shape");
      onRows(parsed.data);
      if (skip) {
        setStart("");
        setEnd("");
        setNote({ tone: "success", text: t("holiday_saved") });
      }
    } catch (err) {
      setNote({ tone: "error", text: detailToMessage(err?.response?.data?.detail) || t("save_failed") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 pb-4 pt-1" data-testid="rescue-holiday">
      <p className="text-sm text-fg-muted">{t(rows.length > 1 ? "holiday_help_many" : "holiday_help")}</p>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm min-w-0">
          {t("holiday_from")}
          <DateField size="xs" min={min} max={max} value={start} onChange={(v) => { setStart(v); if (!end || end < v) setEnd(v); }} testId="rescue-holiday-from" className="mt-1" />
        </label>
        <label className="text-sm min-w-0">
          {t("holiday_to")}
          <DateField size="xs" min={start || min} max={max} value={end} onChange={setEnd} testId="rescue-holiday-to" className="mt-1" />
        </label>
      </div>
      <Button type="button" variant="outlined" busy={busy} disabled={!start || !end || end < start || start < min || end > max} onClick={() => send(start, end, true)} data-testid="rescue-holiday-save">
        {t("holiday_save")}
      </Button>
      {note && (
        <InlineMessage tone={note.tone} data-testid="rescue-holiday-note">
          {note.text}
        </InlineMessage>
      )}
      {runs.length > 0 && (
        <Divided className="space-y-2" data-testid="rescue-holiday-list">
          <SmallTitle>{t("holiday_list")}</SmallTitle>
          <ul className="space-y-1">
            {runs.map((run) => (
              <li key={run.start} className="flex items-center justify-between gap-2" data-testid="rescue-holiday-run">
                <span className="text-sm text-text" dir="ltr">
                  {run.start === run.end ? dayMonth(run.start) : `${dayMonth(run.start)}–${dayMonth(run.end)}`}
                </span>
                <Button type="button" variant="text" size="sm" busy={busy} onClick={() => send(run.start, run.end, false)} data-testid="rescue-holiday-bring-back" className="underline">
                  {t("holiday_bring_back")}
                </Button>
              </li>
            ))}
          </ul>
        </Divided>
      )}
    </div>
  );
}
