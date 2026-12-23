// @ts-check
"use client";
/**
 * Module:   RescueScheduleForm
 * Purpose:  The weekly surprise-bag routine of every pickup point: days,
 *           hours, how many bags and the price, set once; then the coming two
 *           weeks as days to skip or bring back.
 * Does NOT: publish a bag (the server does, on save and every hour) or cancel
 *           one already up. Tomorrow is skipped from the strip on the rescue
 *           tab (RescueScheduleStrip), which also cancels its bag, so the list
 *           here starts the day after tomorrow.
 * Related:  backend/app/routers/rescue.py (schedule routes) ·
 *           app/[locale]/producer/dashboard/rescue/schedule/page.js (the page)
 * History:  MEH-3703 (creation); follow-up: 24-hour hour/minute selects
 *           (ui/TimeOfDaySelect) and the bag's worth, as on the publish form.
 *           Several branches (04/12): «כדאי לדעת» names the two things each
 *           point does on its own, and a saved routine can be copied to every
 *           other point in one action (one PUT per point, the same route).
 */

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import { Link as LocaleLink } from "@/i18n/navigation";
import api from "@/lib/api";
import {
  ListMySchedulesProducersMeRescueSchedulesGetResponse as SchedulesOut,
  SkipMyRangeProducersMeRescueSchedulesSkipRangePutResponse as SkipRangeOut,
} from "@/lib/generated/api.zod";
import { israelToday } from "@/lib/israel-date";
import useIsraelToday from "@/lib/use-israel-today";
import { detailToMessage } from "@/lib/errors";
import { agorotToShekels, shekelsToAgorot } from "@/lib/money";
import { DAY_MS, RESCUE_CANCEL_CUTOFFS, RESCUE_MAX_QTY, RESCUE_SKIP_DAYS_AHEAD } from "@/lib/rescue";
import Button from "@/components/ui/Button";
import ActionRow from "@/components/ui/ActionRow";
import FieldHelpLabel from "@/components/FieldHelpLabel";
import Input from "@/components/ui/Input";
import DateField from "@/components/ui/DateField";
import InlineMessage from "@/components/ui/InlineMessage";
import Checkbox from "@/components/ui/Checkbox";
import Heading from "@/components/ui/Heading";
import Select from "@/components/ui/Select";
import TimeOfDaySelect from "@/components/ui/TimeOfDaySelect";
import WeekdayChips from "@/components/ui/WeekdayChips";
import Pressable from "@/components/ui/Pressable";
import { SkeletonRows } from "@/components/Skeleton";

// Tomorrow is the strip's; the list starts the day after.
const FIRST_LISTED = 2;
/**
 * The form's state. Quantity and price hold the input's text while it is
 * being typed (it may be empty); the save turns them into numbers.
 * @typedef {{ weekday: number, pickup_start: string, pickup_end: string, qty: number | string }} DayHours
 * @typedef {{ weekdays: number, pickup_start: string, pickup_end: string, cancel_minutes: number, qty: number | string, price: number | string, worth: number | string, paused: boolean, day_hours: DayHours[] }} Draft
 */
/** @type {Draft} */
const DEFAULTS = { weekdays: 0, pickup_start: "18:00", pickup_end: "20:00", cancel_minutes: 30, qty: 4, price: 15, worth: "", paused: false, day_hours: [] };

/** The day rows the save sends: only days still on the routine, numbers as numbers.
 * @param {DayHours[]} rows @param {number} mask */
function dayHoursBody(rows, mask) {
  return rows
    .filter((d) => (mask & d.weekday) !== 0)
    .map((d) => ({ weekday: d.weekday, pickup_start: d.pickup_start, pickup_end: d.pickup_end, qty: Number(d.qty) }));
}

/**
 * The routine days from the day after tomorrow up to two weeks ahead.
 * @param {number} mask @param {string} today
 * @returns {{ day: string, weekday: number }[]}
 */
export function upcomingDays(mask, today) {
  const base = Date.parse(`${today}T12:00:00Z`);
  const out = [];
  for (let n = FIRST_LISTED; n <= RESCUE_SKIP_DAYS_AHEAD; n += 1) {
    const d = new Date(base + n * DAY_MS);
    const weekday = d.getUTCDay();
    if (mask & (1 << weekday)) out.push({ day: israelToday(d), weekday }); // noon UTC: the same Israel day
  }
  return out;
}

/**
 * The routine as the save route takes it, without the days skipped: a skip
 * belongs to one point, so a copy never carries it.
 * @param {any} schedule
 */
export function routineBody(schedule) {
  return {
    weekdays: schedule.weekdays,
    pickup_start: schedule.pickup_start,
    pickup_end: schedule.pickup_end,
    cancel_minutes: schedule.cancel_minutes,
    qty: schedule.qty,
    price_agorot: schedule.price_agorot,
    value_min_agorot: schedule.value_min_agorot ?? null,
    value_max_agorot: schedule.value_max_agorot ?? null,
    paused: Boolean(schedule.paused),
    day_hours: dayHoursBody(schedule.day_hours || [], schedule.weekdays),
  };
}

/** The first day a holiday may start (tomorrow is the strip's) and how far
 * ahead it may end: HOLIDAY_FIRST_DAY and HOLIDAY_DAYS_AHEAD in
 * backend/app/schemas/rescue_schedule.py. */
const HOLIDAY_FIRST_DAY = 2;
const HOLIDAY_DAYS_AHEAD = 120;

/** @param {string} today @param {number} n */
const dayPlus = (today, n) => israelToday(new Date(Date.parse(`${today}T12:00:00Z`) + n * DAY_MS));

/**
 * The skipped days of every point, from the first a holiday may touch,
 * joined into runs (one run = one «להחזיר»). Only routine weekdays are
 * stored, so a day no point works on does not break a run: a two-week
 * holiday of a Sunday-and-Wednesday routine is one run, not four.
 * @param {any[]} rows @param {string} today
 * @returns {{ start: string, end: string }[]}
 */
export function skippedRuns(rows, today) {
  const first = dayPlus(today, HOLIDAY_FIRST_DAY);
  const days = [...new Set(rows.flatMap((r) => r.schedule?.skip_dates || []))].filter((d) => d >= first).sort();
  const worked = rows.reduce((mask, r) => mask | (r.schedule?.weekdays || 0), 0);
  /** @param {string} d */
  const isWorked = (d) => (worked & (1 << new Date(`${d}T12:00:00Z`).getUTCDay())) !== 0;
  const runs = [];
  for (const d of days) {
    const last = runs[runs.length - 1];
    let next = last ? dayPlus(last.end, 1) : null;
    while (next && next < d && !isWorked(next)) next = dayPlus(next, 1);
    if (last && next === d) last.end = d;
    else runs.push({ start: d, end: d });
  }
  return runs;
}

/** dd/mm of an ISO day. @param {string} d */
const dayMonth = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** @param {{ rows: any[], today: string, onRows: (rows: any[]) => void }} props */
function HolidayRange({ rows, today, onRows }) {
  const t = useTranslations("rescue.schedule");
  const min = dayPlus(today, HOLIDAY_FIRST_DAY);
  const max = dayPlus(today, HOLIDAY_DAYS_AHEAD);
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
      setNote({ tone: "error", text: detailToMessage(err?.response?.data?.detail) || t("failed") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="border border-border rounded-md px-4 py-4 space-y-3" data-testid="rescue-holiday">
      <Heading level={2}>{t("holiday_title")}</Heading>
      <p className="font-body-sm text-sm text-fg-muted">{t(rows.length > 1 ? "holiday_help_many" : "holiday_help")}</p>
      <div className="grid grid-cols-2 gap-3">
        <label className="font-body-sm text-sm min-w-0">
          {t("holiday_from")}
          <DateField size="xs" min={min} max={max} value={start} onChange={(v) => { setStart(v); if (!end || end < v) setEnd(v); }} testId="rescue-holiday-from" className="mt-1" />
        </label>
        <label className="font-body-sm text-sm min-w-0">
          {t("holiday_to")}
          <DateField size="xs" min={start || min} max={max} value={end} onChange={setEnd} testId="rescue-holiday-to" className="mt-1" />
        </label>
      </div>
      <Button type="button" variant="outlined" disabled={busy || !start || !end || end < start || start < min || end > max} onClick={() => send(start, end, true)} data-testid="rescue-holiday-save">
        {t("holiday_save")}
      </Button>
      {note && (
        <InlineMessage tone={note.tone} data-testid="rescue-holiday-note">
          {note.text}
        </InlineMessage>
      )}
      {runs.length > 0 && (
        <div className="space-y-2 border-t border-border pt-3" data-testid="rescue-holiday-list">
          <p className="font-body-sm text-sm text-text font-medium">{t("holiday_list")}</p>
          <ul className="space-y-1">
            {runs.map((run) => (
              <li key={run.start} className="flex items-center justify-between gap-2" data-testid="rescue-holiday-run">
                <span className="font-body-sm text-sm text-text" dir="ltr">
                  {run.start === run.end ? dayMonth(run.start) : `${dayMonth(run.start)}–${dayMonth(run.end)}`}
                </span>
                <Button type="button" variant="text" size="sm" disabled={busy} onClick={() => send(run.start, run.end, false)} data-testid="rescue-holiday-bring-back" className="underline">
                  {t("holiday_bring_back")}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** @param {any} row */
const placeOf = (row) => row.label || row.address || "";

/** @param {any} schedule @returns {Draft} */
function draftOf(schedule) {
  if (!schedule) return { ...DEFAULTS };
  return {
    weekdays: schedule.weekdays,
    pickup_start: schedule.pickup_start,
    pickup_end: schedule.pickup_end,
    cancel_minutes: schedule.cancel_minutes,
    qty: schedule.qty,
    price: agorotToShekels(schedule.price_agorot),
    worth: typeof schedule.value_min_agorot === "number" ? agorotToShekels(schedule.value_min_agorot) : "",
    paused: Boolean(schedule.paused),
    day_hours: (schedule.day_hours || []).map((/** @type {DayHours} */ d) => ({ ...d })),
  };
}

/**
 * Weekdays whose pickup window or number of bags differs from the routine's
 * line (TGTG's Schedule tab sets them per weekday). Only days ticked above
 * can be added; a day unticked drops its row on save.
 * @param {{ draft: Draft, set: (patch: Partial<Draft>) => void, pointId: string }} props
 */
function DayHoursRows({ draft, set, pointId }) {
  const t = useTranslations("rescue.schedule");
  const tf = useTranslations("rescue.dashboard.field");
  const tw = useTranslations("product_weekdays");
  const longDays = tw("days_long").split(",");
  const titleId = `rescue-day-hours-title-${pointId}`;
  const shown = draft.day_hours.filter((d) => (draft.weekdays & d.weekday) !== 0);
  const free = longDays.map((_, i) => 1 << i).filter((bit) => (draft.weekdays & bit) !== 0 && !shown.some((d) => d.weekday === bit));
  const patchRow = (/** @type {number} */ bit, /** @type {Partial<DayHours>} */ patch) =>
    set({ day_hours: draft.day_hours.map((d) => (d.weekday === bit ? { ...d, ...patch } : d)) });
  const add = (/** @type {number} */ bit) =>
    set({
      day_hours: [...draft.day_hours.filter((d) => d.weekday !== bit), { weekday: bit, pickup_start: draft.pickup_start, pickup_end: draft.pickup_end, qty: draft.qty }].sort(
        (a, b) => a.weekday - b.weekday,
      ),
    });
  if (draft.weekdays === 0) return null;

  return (
    <div className="space-y-3 border-t border-border pt-3" role="group" aria-labelledby={titleId} data-testid="rescue-day-hours">
      <FieldHelpLabel labelId={titleId} label={t("day_hours_title")} help={t("day_hours_help")} testId="rescue-day-hours-help" />
      {shown.map((d) => {
        const name = longDays[Math.log2(d.weekday)];
        const nameId = `rescue-day-hours-${pointId}-${d.weekday}`;
        return (
          <div key={d.weekday} role="group" aria-labelledby={nameId} className="space-y-2 rounded-md bg-surface-card px-3 py-3" data-testid="rescue-day-hours-row">
            <div className="flex items-center justify-between gap-2">
              <p id={nameId} className="font-body-sm text-sm text-text font-medium">{name}</p>
              <Button type="button" variant="text" size="sm" aria-label={`${t("day_hours_remove")} ${name}`} onClick={() => set({ day_hours: draft.day_hours.filter((x) => x.weekday !== d.weekday) })} data-testid="rescue-day-hours-remove" className="underline">
                {t("day_hours_remove")}
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="font-body-sm text-sm min-w-0" role="group" aria-label={`${name} ${tf("from")}`}>
                <span>{tf("from")}</span>
                <TimeOfDaySelect value={d.pickup_start} onChange={(v) => patchRow(d.weekday, { pickup_start: v })} hourLabel={tf("from_hour")} minuteLabel={tf("from_minute")} testId="rescue-day-hours-from" className="mt-1" />
              </div>
              <div className="font-body-sm text-sm min-w-0" role="group" aria-label={`${name} ${tf("to")}`}>
                <span>{tf("to")}</span>
                <TimeOfDaySelect value={d.pickup_end} onChange={(v) => patchRow(d.weekday, { pickup_end: v })} hourLabel={tf("to_hour")} minuteLabel={tf("to_minute")} testId="rescue-day-hours-to" className="mt-1" />
              </div>
              <label className="font-body-sm text-sm col-span-2">
                {tf("qty")}
                <Input inline size="xs" type="number" min={1} max={RESCUE_MAX_QTY} value={d.qty} onChange={(e) => patchRow(d.weekday, { qty: e.target.value })} data-testid="rescue-day-hours-qty" className="w-full mt-1" />
              </label>
            </div>
          </div>
        );
      })}
      {free.length > 0 && (
        <label className="font-body-sm text-sm block">
          {t("day_hours_add")}
          <Select inline size="xs" value="" onChange={(e) => e.target.value && add(Number(e.target.value))} data-testid="rescue-day-hours-add" className="w-full mt-1">
            <option value="">{t("day_hours_pick")}</option>
            {free.map((bit) => (
              <option key={bit} value={bit}>
                {longDays[Math.log2(bit)]}
              </option>
            ))}
          </Select>
        </label>
      )}
    </div>
  );
}

/** @param {{ row: any, today: string, onSaved: (row: any) => void, others?: any[], onCopied?: (ids: string[]) => void }} props */
function PointRoutine({ row, today, onSaved, others = [], onCopied = () => {} }) {
  const t = useTranslations("rescue.schedule");
  const tf = useTranslations("rescue.dashboard.field");
  const tw = useTranslations("product_weekdays");
  const [draft, setDraft] = useState(() => draftOf(row.schedule));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(/** @type {{ tone: "error" | "success", text: string } | null} */ (null));
  const [askCopy, setAskCopy] = useState(false);
  const id = row.producer_location_id;
  const set = (/** @type {Partial<Draft>} */ patch) => setDraft((d) => ({ ...d, ...patch }));

  async function run(/** @type {() => Promise<any>} */ call, /** @type {string} */ okKey) {
    setBusy(true);
    setNote(null);
    try {
      const res = await call();
      onSaved(res.data);
      if (okKey) setNote({ tone: "success", text: t(okKey) });
    } catch (err) {
      setNote({ tone: "error", text: detailToMessage(err?.response?.data?.detail) || t("failed") });
    } finally {
      setBusy(false);
    }
  }

  const save = () =>
    run(
      () =>
        api.put(`/producers/me/rescue/locations/${id}/schedule`, {
          weekdays: draft.weekdays,
          pickup_start: draft.pickup_start,
          pickup_end: draft.pickup_end,
          cancel_minutes: Number(draft.cancel_minutes),
          qty: Number(draft.qty),
          price_agorot: shekelsToAgorot(Number(draft.price)),
          // Buyers see a worth only above the price (worthAgorot), so one at
          // or below it is cleared rather than stored (as on the publish form).
          value_min_agorot: Number(draft.worth) > Number(draft.price) ? shekelsToAgorot(Number(draft.worth)) : null,
          paused: draft.paused,
          day_hours: dayHoursBody(draft.day_hours, draft.weekdays),
        }),
      "saved",
    );
  const remove = () =>
    run(async () => {
      const res = await api.delete(`/producers/me/rescue/locations/${id}/schedule`);
      setDraft({ ...DEFAULTS });
      return res;
    }, "removed");
  const toggleSkip = (/** @type {string} */ day, /** @type {boolean} */ skipped) =>
    run(
      () =>
        skipped
          ? api.delete(`/producers/me/rescue/locations/${id}/schedule/skips/${day}`)
          : api.put(`/producers/me/rescue/locations/${id}/schedule/skips/${day}`),
      "",
    );

  // Copy the SAVED routine (not the fields being edited) to every other
  // point with an exact address. One request per point: a point the server
  // refuses (outside the pilot, say) is named, the others are still copied.
  async function copyToOthers() {
    setBusy(true);
    setNote(null);
    setAskCopy(false);
    const body = routineBody(row.schedule);
    const results = await Promise.allSettled(
      others.map((o) => api.put(`/producers/me/rescue/locations/${o.producer_location_id}/schedule`, body)),
    );
    const failed = [];
    const copiedIds = [];
    results.forEach((r, i) => {
      if (r.status === "fulfilled") {
        copiedIds.push(others[i].producer_location_id);
        onSaved(r.value.data);
      } else failed.push(placeOf(others[i]));
    });
    const copied = copiedIds.length;
    // The forms of the points just copied to show what they now hold, so a
    // save there cannot write the old fields back over the copy.
    onCopied(copiedIds);
    setBusy(false);
    if (failed.length) setNote({ tone: "error", text: t("copy_failed", { places: failed.join(", ") }) });
    else setNote({ tone: "success", text: t("copied", { n: copied }) });
  }
  const overwritten = others.filter((o) => o.schedule).map(placeOf);
  // The copy sends the saved routine; with edits not yet saved it would send
  // something other than what is on screen, so it waits for the save.
  // Typed numbers are text until saved; compare them as numbers, or a save
  // would leave the form «unsaved» and the copy button off.
  const asSaved = (/** @type {Draft} */ d) => ({ ...d, qty: Number(d.qty), day_hours: dayHoursBody(d.day_hours, d.weekdays) });
  const dirty = Boolean(row.schedule) && JSON.stringify(asSaved(draft)) !== JSON.stringify(asSaved(draftOf(row.schedule)));
  const badDay = draft.day_hours.some((d) => (draft.weekdays & d.weekday) !== 0 && (d.pickup_end <= d.pickup_start || !(Number(d.qty) >= 1)));

  const place = placeOf(row);
  const daysId = `rescue-schedule-days-${id}`;
  const worthId = `rescue-schedule-worth-${id}`;
  const fromId = `rescue-schedule-from-label-${id}`;
  const toId = `rescue-schedule-to-label-${id}`;
  const skips = row.schedule?.skip_dates || [];
  const longDays = tw("days_long").split(",");

  if (!row.exact) {
    return (
      <section className="border border-border rounded-md px-4 py-4 space-y-1" data-testid="rescue-schedule-point">
        {place && <Heading level={2}>{place}</Heading>}
        <p className="font-body-sm text-sm text-fg-muted" data-testid="rescue-schedule-not-exact">{t("point_not_exact")}</p>
      </section>
    );
  }

  return (
    <section className="border border-border rounded-md px-4 py-4 space-y-4" data-testid="rescue-schedule-point">
      {place && <Heading level={2}>{place}</Heading>}
      <div className="space-y-2">
        <p id={daysId} className="font-body-sm text-sm text-text font-medium">{t("days_label")}</p>
        <WeekdayChips labelledBy={daysId} value={draft.weekdays} onChange={(mask) => set({ weekdays: mask ?? 0, day_hours: draft.day_hours.filter((d) => ((mask ?? 0) & d.weekday) !== 0) })} testIdPrefix="rescue-schedule-day" />
        {draft.weekdays === 0 && <p className="font-body-sm text-sm text-fg-muted" data-testid="rescue-schedule-none-picked">{t("none_picked")}</p>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="font-body-sm text-sm">
          {tf("qty")}
          <Input inline size="xs" type="number" min={1} max={RESCUE_MAX_QTY} value={draft.qty} onChange={(e) => set({ qty: e.target.value })} data-testid="rescue-schedule-qty" className="w-full mt-1" />
        </label>
        <label className="font-body-sm text-sm">
          {tf("price")}
          <Input inline size="xs" type="number" min={0} value={draft.price} onChange={(e) => set({ price: e.target.value })} data-testid="rescue-schedule-price" className="w-full mt-1" />
        </label>
        <div className="font-body-sm text-sm col-span-2">
          <FieldHelpLabel htmlFor={worthId} helpId={`${worthId}-help`} label={tf("worth")} help={tf("worth_help")} testId="rescue-schedule-worth-help" />
          <Input id={worthId} aria-describedby={`${worthId}-help`} inline size="xs" type="number" min={0} inputMode="numeric" value={draft.worth} onChange={(e) => set({ worth: e.target.value })} data-testid="rescue-schedule-worth" className="w-full" />
        </div>
        {/* Hour and minute selects, not <input type="time">, which shows AM/PM
            on a device set to English (MEH-3823). min-w-0: MEH-2730. */}
        <div className="font-body-sm text-sm min-w-0" role="group" aria-labelledby={fromId}>
          <span id={fromId}>{tf("from")}</span>
          <TimeOfDaySelect value={draft.pickup_start} onChange={(v) => set({ pickup_start: v })} hourLabel={tf("from_hour")} minuteLabel={tf("from_minute")} testId="rescue-schedule-from" className="mt-1" />
        </div>
        <div className="font-body-sm text-sm min-w-0" role="group" aria-labelledby={toId}>
          <span id={toId}>{tf("to")}</span>
          <TimeOfDaySelect value={draft.pickup_end} onChange={(v) => set({ pickup_end: v })} hourLabel={tf("to_hour")} minuteLabel={tf("to_minute")} testId="rescue-schedule-to" className="mt-1" />
        </div>
        <label className="font-body-sm text-sm col-span-2">
          {tf("cancel")}
          <Select
            inline
            size="xs"
            value={draft.cancel_minutes}
            onChange={(e) => set({ cancel_minutes: Number(e.target.value) })}
            data-testid="rescue-schedule-cancel"
            className="w-full mt-1"
          >
            {RESCUE_CANCEL_CUTOFFS.map(([minutes, key]) => (
              <option key={minutes} value={minutes}>
                {tf(`cancel_${key}`)}
              </option>
            ))}
          </Select>
        </label>
      </div>
      <DayHoursRows draft={draft} set={set} pointId={id} />
      {row.schedule && (
        <Checkbox
          className="flex items-start gap-2 font-body-sm text-sm text-text"
          boxClassName="mt-0.5"
          checked={draft.paused}
          onChange={(e) => set({ paused: e.target.checked })}
          data-testid="rescue-schedule-paused"
        >
          <span>
            {t("paused")}
            <span className="block text-fg-muted">{t("paused_help")}</span>
          </span>
        </Checkbox>
      )}
      <ActionRow>
        <Button type="button" variant="primary" disabled={busy || draft.weekdays === 0 || badDay} onClick={save} data-testid="rescue-schedule-save">
          {t("save")}
        </Button>
        {row.schedule && (
          <Button type="button" variant="outlined" disabled={busy} onClick={remove} data-testid="rescue-schedule-remove">
            {t("remove")}
          </Button>
        )}
      </ActionRow>
      {row.schedule && others.length > 0 && !askCopy && dirty && (
        <p className="font-body-sm text-sm text-fg-muted" data-testid="rescue-schedule-copy-save-first">{t("copy_save_first")}</p>
      )}
      {row.schedule && others.length > 0 && !askCopy && (
        <Button
          type="button"
          variant="text"
          size="sm"
          disabled={busy || dirty}
          onClick={() => (overwritten.length ? setAskCopy(true) : copyToOthers())}
          data-testid="rescue-schedule-copy"
          className="underline"
        >
          {t("copy_all")}
        </Button>
      )}
      {askCopy && (
        <div className="space-y-2" data-testid="rescue-schedule-copy-ask">
          <p className="font-body-sm text-sm text-text">{t("copy_ask", { places: overwritten.join(", ") })}</p>
          <ActionRow>
            <Button type="button" variant="primary" size="sm" disabled={busy} onClick={copyToOthers} data-testid="rescue-schedule-copy-yes">
              {t("copy_yes")}
            </Button>
            <Button type="button" variant="outlined" size="sm" disabled={busy} onClick={() => setAskCopy(false)} data-testid="rescue-schedule-copy-no">
              {t("copy_no")}
            </Button>
          </ActionRow>
        </div>
      )}
      {note && (
        <InlineMessage tone={note.tone} data-testid="rescue-schedule-note">
          {note.text}
        </InlineMessage>
      )}
      {row.schedule && !row.schedule.paused && (
        <div className="space-y-2 border-t border-border pt-3" data-testid="rescue-schedule-upcoming">
          <p className="font-body-sm text-sm text-text font-medium">{t("upcoming_title")}</p>
          <p className="font-body-sm text-sm text-fg-muted">{t("upcoming_help")}</p>
          <ul className="flex flex-wrap gap-2">
            {upcomingDays(row.schedule.weekdays, today).map(({ day, weekday }) => {
              const skipped = skips.includes(day);
              return (
                <li key={day}>
                  <Pressable
                    type="button"
                    disabled={busy}
                    aria-pressed={skipped}
                    onClick={() => toggleSkip(day, skipped)}
                    data-testid="rescue-schedule-upcoming-day"
                    className={`min-h-touch rounded-md border px-3 py-1 text-sm text-start focus-ring ${skipped ? "border-border bg-surface text-fg-muted line-through" : "border-primary bg-green-50 text-text"}`}
                  >
                    {longDays[weekday]} {day.slice(8, 10)}/{day.slice(5, 7)}
                    {skipped && <span className="ms-1 no-underline">· {t("day_skipped")}</span>}
                  </Pressable>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}

/** @param {{ today?: string }} props */
export default function RescueScheduleForm({ today }) {
  const t = useTranslations("rescue.schedule");
  const ta = useTranslations("a11y");
  const [rows, setRows] = useState(/** @type {any[] | null} */ (null));
  const [failed, setFailed] = useState(false);
  // Bumped for a point a routine was copied to, so its form starts again
  // from what it now holds.
  const [copies, setCopies] = useState(/** @type {Record<string, number>} */ ({}));
  const fallbackDay = useIsraelToday(); // MEH-3861: when no `today` is passed
  const day = today || fallbackDay;

  const load = useCallback(() => {
    api
      .get("/producers/me/rescue/schedules")
      .then((r) => {
        // Rule 19: the shape is checked before it is read.
        const parsed = SchedulesOut.safeParse(r.data);
        if (parsed.success) setRows(parsed.data);
        else setFailed(true);
      })
      .catch(() => setFailed(true));
  }, []);
  useEffect(load, [load]);

  if (failed) return <InlineMessage tone="error">{t("failed")}</InlineMessage>;
  if (!rows) return <SkeletonRows count={2} lines={3} rowClassName="rounded-md bg-surface-card border border-border px-4 py-3" className="space-y-4" label={ta("loading")} />;
  if (rows.length === 0) {
    return (
      <div className="space-y-3" data-testid="rescue-schedule-no-points">
        <p className="font-body-sm text-sm text-text">{t("no_points")}</p>
        <LocaleLink href="/producer/dashboard/edit#locations" className="inline-block text-primary underline font-medium">
          {t("no_points_cta")}
        </LocaleLink>
      </div>
    );
  }
  const replace = (/** @type {any} */ next) =>
    setRows((all) => (all || []).map((r) => (r.producer_location_id === next.producer_location_id ? next : r)));
  // A copy goes only where a bag can be published: an exact address.
  const exactRows = rows.filter((r) => r.exact);
  return (
    <div className="space-y-4">
      <section className="rounded-md bg-surface-card border border-border px-4 py-3 space-y-1" data-testid="rescue-schedule-know">
        <p className="font-body-sm text-sm font-bold text-text">{t("know_title")}</p>
        <ul className="list-disc ps-5 space-y-1 font-body-sm text-sm text-text">
          <li data-testid="rescue-schedule-know-auto">{t(rows.length > 1 ? "know_auto_many" : "know_auto")}</li>
          <li data-testid="rescue-schedule-know-skip">{t("know_skip")}</li>
        </ul>
      </section>
      {rows.some((r) => r.schedule) && (
        <HolidayRange
          rows={rows}
          today={day}
          onRows={(next) => setRows((all) => (all || []).map((r) => next.find((n) => n.producer_location_id === r.producer_location_id) || r))}
        />
      )}
      {rows.map((row) => (
        <PointRoutine
          key={`${row.producer_location_id}:${copies[row.producer_location_id] || 0}`}
          row={row}
          today={day}
          onSaved={replace}
          onCopied={(ids) => setCopies((c) => Object.fromEntries([...Object.entries(c), ...ids.map((x) => [x, (c[x] || 0) + 1])]))}
          others={row.exact ? exactRows.filter((r) => r.producer_location_id !== row.producer_location_id) : []}
        />
      ))}
    </div>
  );
}
