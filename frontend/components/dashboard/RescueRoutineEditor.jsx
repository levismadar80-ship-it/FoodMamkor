// @ts-check
"use client";
/**
 * Module:   RescueRoutineEditor
 * Purpose:  One form for a weekly surprise-bag schedule: days, bags, price,
 *           hours, and which pickup points hold it. It says before the save
 *           whose schedule is replaced or removed, and after it which points
 *           did not take it.
 * Does NOT: read the points (RescueScheduleForm.jsx does) or work out what a
 *           save changes (lib/rescue-routine.js). Pausing sends the saved
 *           schedule, never fields still being typed.
 * Related:  components/dashboard/RescueRoutineList.jsx ·
 *           components/dashboard/RescueDayHoursRows.jsx ·
 *           backend/app/routers/rescue.py (one PUT per point, 30 a minute)
 * History:  MEH-3703 (a form per point, inside RescueScheduleForm.jsx) ·
 *           MEH-4480 (one form for several points replaced «copy to the others»).
 */
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { PriceVatHint } from "@/components/dashboard/ListingHints";
import { useTranslations } from "next-intl";
import FieldHelpLabel from "@/components/FieldHelpLabel";
import RescueDayHoursRows from "@/components/dashboard/RescueDayHoursRows";
import RescueDisclosure from "@/components/dashboard/RescueDisclosure";
import RescueRoutinePoints from "@/components/dashboard/RescueRoutinePoints";
import { RESCUE_CARD } from "@/components/dashboard/RescueTodayCard";
import ActionRow from "@/components/ui/ActionRow";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import TimeOfDaySelect from "@/components/ui/TimeOfDaySelect";
import WeekdayChips from "@/components/ui/WeekdayChips";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { RESCUE_CANCEL_CUTOFFS, RESCUE_MAX_QTY } from "@/lib/rescue";
import { draftProblem, draftBody, draftOf, placeOf, pointId, routineBody, savePlan } from "@/lib/rescue-routine";
import { movedSeen, withSeen } from "@/lib/use-seen";
import { MARKET } from "@/lib/site-region";
import { uiNames } from "@/components/ui/UiNames";

/** @typedef {{ text: string, error?: boolean, saved?: string, retry?: () => void } | null} Note saved: the line before a partial failure; retry: what «נסו שוב» does */

// The address is written inside each call: that is how unwired-route-guard finds the caller.
const putSchedule = (/** @type {any} */ row, /** @type {object} */ body) => api.put(`/producers/me/rescue/locations/${pointId(row)}/schedule`, body);
const dropSchedule = (/** @type {any} */ row) => api.delete(`/producers/me/rescue/locations/${pointId(row)}/schedule`);

const SERVER_ERROR = 500;

/** The routine as the form opened with it, blank fields when there was none, so
 * «no routine» is compared too (MEH-3625). @param {any} body @param {any} schedule */
const openedAs = (body, schedule) => schedule ?? Object.fromEntries(Object.keys(body).map((key) => [key, null]));

/** What of a save whose answer was lost did reach the point, by the row read
 * again after it. @param {any} sent @param {any} schedule */
const landed = (sent, schedule) =>
  Object.fromEntries(Object.entries(sent).filter(([key, value]) => JSON.stringify(schedule?.[key]) === JSON.stringify(value)));

/** One request per point, all sent even when one fails. @param {[any, () => Promise<any>, any?][]} calls */
async function sendAll(calls) {
  const results = await Promise.allSettled(calls.map(([, call]) => call()));
  const failed = calls.filter((_, i) => results[i].status === "rejected").map(([row]) => row);
  const next = results.flatMap((r) => (r.status === "fulfilled" ? [r.value.data] : []));
  // No answer, or a server error: the point may have taken it all the same.
  const unsure = results.some((r) => r.status === "rejected" && !(r.reason?.response?.status < SERVER_ERROR));
  const details = results.flatMap((r) => (r.status === "rejected" ? [detailToMessage(r.reason?.response?.data?.detail)] : []));
  return { failed, next, unsure, detail: [...new Set(details.filter(Boolean))].join(" ") };
}

/**
 * @param {{
 *   rows: any[], points: string[], origin: string[], single: boolean, title?: string,
 *   onRows: (rows: any[]) => void, onReread: () => Promise<void>, onDone?: (note: string) => void, onBusy?: (busy: boolean) => void,
 * }} props rows: every point bags can go out from; points: ticked at the start;
 *   origin: those that hold the schedule being edited; single: the business has
 *   one such point, so the form is the page and stays open after a save;
 *   onReread: reads the points again, and never rejects
 */
export default function RescueRoutineEditor({ rows, points, origin: firstOrigin, single, title, onRows, onReread, onDone, onBusy }) {
  const t = useTranslations("rescue.schedule");
  const tDash = useTranslations("rescue.dashboard");
  const [origin, setOrigin] = useState(firstOrigin);
  const [ticked, setTicked] = useState(points);
  const held = rows.filter((r) => r.schedule && origin.includes(pointId(r)));
  const [draft, setDraft] = useState(() => draftOf(held[0]?.schedule));
  const [more, setMore] = useState(draft.day_hours.length > 0);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(/** @type {Note} */ (null));
  const titleId = useId();
  const box = useRef(/** @type {HTMLElement | null} */ (null));
  useEffect(() => {
    if (!single) box.current?.focus();
  }, [single]);
  // The button pressed is gone after «הסרת הלוח» and «לא»: the focus goes on to what took its place.
  const focusNext = useRef("");
  useEffect(() => {
    if (!focusNext.current) return;
    /** @type {HTMLElement | null | undefined} */ (box.current?.querySelector(`[data-testid=${focusNext.current}]`))?.focus();
    focusNext.current = "";
  }, [asking]);

  // What a save keeps or sets. Not read from the points: after a pause that only
  // some of them took, a save must not start those again.
  const [paused, setPaused] = useState(held.length > 0 && held.every((r) => r.schedule.paused));
  const plan = savePlan({ rows, origin, ticked, draft, paused });
  const problem = draftProblem(draft);
  const set = (/** @type {Partial<import("@/lib/rescue-routine").Draft>} */ patch) => {
    setNote(null);
    setDraft((d) => ({ ...d, ...patch }));
  };

  // MEH-3625: each point's routine when the form opened. Another window may
  // have changed it since; a save says what this one had seen.
  const opened = useRef(new Map(rows.map((r) => [pointId(r), r.schedule ?? null])));
  const unanswered = useRef(new Map());
  /** @param {any} r @param {any} body @returns {[any, () => Promise<any>, any]} */
  const put = (r, body) => {
    const id = pointId(r);
    const lost = unanswered.current.get(id);
    // A removal that landed though its answer was lost: this form's own doing.
    if (unanswered.current.has(id) && !lost && !r.schedule) opened.current.set(id, null);
    if (lost && r.schedule) opened.current.set(id, { ...openedAs(lost, opened.current.get(id)), ...landed(lost, r.schedule) });
    return [r, () => putSchedule(r, withSeen(body, openedAs(body, opened.current.get(id)))), body];
  };

  /** One request per point, and the points it moved on this screen. @param {[any, () => Promise<any>, any?][]} calls a save carries its body, third */
  async function send(calls) {
    setBusy(true);
    onBusy?.(true);
    setNote(null);
    setAsking(false);
    const { failed, next, unsure, detail } = await sendAll(calls);
    unanswered.current = new Map(calls.map(([row, , body]) => [pointId(row), body]));
    for (const row of next) {
      const id = pointId(row);
      const body = unanswered.current.get(id);
      unanswered.current.delete(id);
      opened.current.set(id, row.schedule && body ? movedSeen(openedAs(body, opened.current.get(id)), body, row.schedule) : null);
    }
    onRows(next);
    // The next save and pause go by what the points hold, so it is read again.
    if (unsure) await onReread();
    setBusy(false);
    onBusy?.(false);
    const done = calls.map(([row]) => row).filter((row) => !failed.includes(row)).map(pointId);
    return { done, failed, detail, places: failed.map(placeOf).join(", ") };
  }
  /** Said here, and by the list once the form closes. @param {string} text */
  const finish = (text) => (onDone ? onDone(text) : setNote({ text }));
  const fail = (/** @type {string} */ text, /** @type {string} */ detail, /** @type {() => void} */ retry, /** @type {string | undefined} */ saved = undefined) =>
    setNote({ error: true, text: [text, detail].filter(Boolean).join(" "), retry, saved });

  async function save() {
    const { done, failed, detail, places } = await send([
      ...plan.put.map((r) => put(r, draftBody(draft, paused))),
      .../** @type {[any, () => Promise<any>][]} */ (plan.drop.map((r) => [r, () => dropSchedule(r)])),
    ]);
    const dropped = plan.drop.map(pointId).filter((id) => done.includes(id));
    const saved = done.filter((id) => !dropped.includes(id));
    setOrigin([...new Set([...origin, ...saved])].filter((id) => !dropped.includes(id)));
    if (failed.length === 0) return finish(t(paused ? "saved_paused" : "saved"));
    if (single) return setNote({ error: true, text: detail || t("save_failed") });
    return fail(t("partial_failed", { places }), detail, () => retryRef.current(), saved.length ? t("partial_saved", { n: saved.length }) : undefined);
  }
  // The button stays pressable: a grey one gave no reason (no day, no point).
  const [asked, setAsked] = useState(0);
  const press = () => {
    const ready = !problem && ticked.length > 0;
    setAsked((n) => (ready ? 0 : n + 1));
    return ready ? save() : undefined;
  };
  // «נסו שוב» after a save sends what is left by then, not what was left when it failed.
  const retryRef = useRef(save);
  useLayoutEffect(() => {
    retryRef.current = save;
  });

  /** @param {any[]} at the points still to change @param {boolean} to */
  async function pause(at, to) {
    const { done, failed, detail, places } = await send(
      // Only the pause changes: the rest goes as the point holds it, and is said so.
      at.map((r) => [r, () => putSchedule(r, withSeen({ ...routineBody(r.schedule), paused: to }, r.schedule)), { paused: to }]),
    );
    if (done.length) setPaused(to);
    if (failed.length === 0) return setNote({ text: t(to ? "paused_help" : "resumed") });
    return fail(t("pause_failed", { places }), detail, () => pause(failed, to));
  }

  /** @param {any[]} at the points still to remove */
  async function remove(at) {
    const { done, failed, detail, places } = await send(at.map((r) => [r, () => dropSchedule(r)]));
    setOrigin((ids) => ids.filter((id) => !done.includes(id)));
    // Unticked too, or the next save would give them the schedule back.
    if (!single) setTicked((ids) => ids.filter((id) => !done.includes(id)));
    if (failed.length) return fail(t("remove_failed", { places }), detail, () => remove(failed));
    setDraft(draftOf(null));
    setPaused(false);
    return finish(t("removed"));
  }
  const ask = (/** @type {boolean} */ on) => {
    focusNext.current = on ? "rescue-schedule-remove-ask" : "rescue-schedule-remove";
    setAsking(on);
  };

  return (
    <section ref={box} tabIndex={-1} aria-labelledby={titleId} className={`${RESCUE_CARD} space-y-4 scroll-mt-44 lg:scroll-mt-32 focus:outline-none`} data-testid="rescue-schedule-editor">
      <Heading level={2} id={titleId} className="flex flex-wrap items-center gap-2">
        <span>{title ?? <EditorTitle rows={rows.filter((r) => ticked.includes(pointId(r)))} />}</span>
        {paused && <Badge>{t("paused_mark")}</Badge>}
      </Heading>
      <RoutineFields draft={draft} set={set} each={ticked.length > 1} />
      {!single && <RescueRoutinePoints rows={rows} origin={origin} ticked={ticked} onTicked={(ids) => { setNote(null); setTicked(ids); }} plan={plan} />}
      <div className="border-t border-border">
        <RescueDisclosure title={tDash("more_title")} sub={t("more_sub")} open={more || Boolean(problem?.weekday)} onToggle={() => setMore((v) => !v)} testId="rescue-schedule-more" className="py-2">
          <MoreFields draft={draft} set={set} />
        </RescueDisclosure>
      </div>
      <Button busy={busy} onClick={press} data-testid="rescue-schedule-save" className="w-full">{t("save")}</Button>
      {/* Said again on every press: a new key is a new alert. */}
      {problem && (asked > 0 || problem.key !== "none_picked") && <ProblemLine key={asked} problem={problem} />}
      {!problem && asked > 0 && ticked.length === 0 && <InlineMessage key={asked} data-testid="rescue-schedule-problem">{t("points_none")}</InlineMessage>}
      {note && <EditorNote note={note} busy={busy} />}
      {held.length > 0 && !asking && (
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          <Button variant="text" busy={busy} onClick={() => pause(held, !paused)} data-testid="rescue-schedule-pause" className="underline">{t(paused ? "resume" : "paused")}</Button>
          <Button variant="text" busy={busy} onClick={() => ask(true)} data-testid="rescue-schedule-remove" className="underline">{t("remove")}</Button>
        </div>
      )}
      {held.length > 0 && asking && (
        <div tabIndex={-1} className="space-y-2 focus:outline-none" data-testid="rescue-schedule-remove-ask">
          <p className="text-sm text-text">{single ? t("remove_ask") : t("remove_ask_many", { places: held.map(placeOf).join(", ") })}</p>
          <ActionRow>
            <Button variant="danger" busy={busy} onClick={() => remove(held)} data-testid="rescue-schedule-remove-yes">{t("day_hours_remove")}</Button>
            <Button variant="outlined" disabled={busy} onClick={() => ask(false)} data-testid="rescue-schedule-remove-no">{t("remove_no")}</Button>
          </ActionRow>
        </div>
      )}
    </section>
  );
}

/** «הלוח של ארבע נקודות», by the points ticked. @param {{ rows: any[] }} props */
function EditorTitle({ rows }) {
  const t = useTranslations("rescue.schedule");
  if (rows.length === 0) return t("title_plain");
  if (rows.length === 1) return t("title_place", { place: placeOf(rows[0]) });
  return t("title_points", { n: rows.length });
}

/** What stops the save. @param {{ problem: NonNullable<ReturnType<typeof draftProblem>> }} props */
function ProblemLine({ problem }) {
  const t = useTranslations("rescue.schedule");
  const longDays = useTranslations("product_weekdays")("days_long").split(",");
  const tLine = useTranslations("producer.detail.order_sheet.free_line"); // the order sheet asks for a price in the same words
  const why = problem.key === "bad_price" ? tLine("error_price") : t(problem.key, { max: RESCUE_MAX_QTY });
  return (
    <InlineMessage tone="error" data-testid="rescue-schedule-problem">
      {problem.weekday ? `${longDays[Math.log2(problem.weekday)]}: ${why}` : why}
    </InlineMessage>
  );
}

/** @param {{ note: NonNullable<Note>, busy: boolean }} props */
function EditorNote({ note, busy }) {
  const tShared = useTranslations("error");
  if (!note.error) return <InlineMessage tone="success" data-testid="rescue-schedule-note">{note.text}</InlineMessage>;
  return (
    <InlineMessage as="div" variant="box" className="rounded-md px-3 py-3 space-y-2" data-testid="rescue-schedule-note">
      {note.saved && <p className="text-text">{note.saved}</p>}
      <p>{note.text}</p>
      {note.retry && <Button variant="outlined" size="sm" busy={busy} onClick={note.retry} data-testid="rescue-schedule-retry">{tShared("retry")}</Button>}
    </InlineMessage>
  );
}

/** @typedef {{ draft: import("@/lib/rescue-routine").Draft, set: (patch: Partial<import("@/lib/rescue-routine").Draft>) => void }} FieldProps */

/** @param {FieldProps & { each: boolean }} props each: the schedule goes to several points */
function RoutineFields({ draft, set, each }) {
  const t = useTranslations("rescue.schedule");
  const tf = useTranslations("rescue.dashboard.field");
  const id = useId();
  const setDays = (/** @type {number | null} */ mask) => {
    const weekdays = mask ?? 0;
    set({ weekdays, day_hours: draft.day_hours.filter((d) => (weekdays & d.weekday) !== 0) });
  };
  return (
    <>
      <div className="space-y-2">
        <p id={`${id}-days`} className="text-sm text-text font-medium">{t("days_label")}</p>
        <WeekdayChips labelledBy={`${id}-days`} value={draft.weekdays} onChange={setDays} testIdPrefix="rescue-schedule-day" />
        {draft.weekdays === 0 && <p className="text-sm text-fg-muted" data-testid="rescue-schedule-none-picked">{uiNames(t("none_picked"))}</p>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Input label={each ? t("qty_each") : tf("qty")} type="number" inputMode="numeric" min={1} max={RESCUE_MAX_QTY} value={draft.qty} onChange={(e) => set({ qty: e.target.value })} data-testid="rescue-schedule-qty" />
        <Input label={tf("price")} startAdornment={MARKET.currencySymbol} type="number" inputMode="decimal" min={0} step="any" value={draft.price} onChange={(e) => set({ price: e.target.value })} data-testid="rescue-schedule-price" />
        {/* Hour and minute selects, not <input type="time">, which shows AM/PM
            on a device set to English (MEH-3823). min-w-0: MEH-2730. */}
        <div className="text-sm font-medium min-w-0" role="group" aria-labelledby={`${id}-from`}>
          <span id={`${id}-from`}>{tf("from")}</span>
          <TimeOfDaySelect value={draft.pickup_start} onChange={(v) => set({ pickup_start: v })} hourLabel={tf("from_hour")} minuteLabel={tf("from_minute")} testId="rescue-schedule-from" className="mt-1" />
        </div>
        <div className="text-sm font-medium min-w-0" role="group" aria-labelledby={`${id}-to`}>
          <span id={`${id}-to`}>{tf("to")}</span>
          <TimeOfDaySelect value={draft.pickup_end} onChange={(v) => set({ pickup_end: v })} hourLabel={tf("to_hour")} minuteLabel={tf("to_minute")} testId="rescue-schedule-to" className="mt-1" />
        </div>
      </div>
      <PriceVatHint />
    </>
  );
}

/** @param {FieldProps} props */
function MoreFields({ draft, set }) {
  const tf = useTranslations("rescue.dashboard.field");
  const worthId = useId();
  return (
    <div className="space-y-4 pb-2 pt-1">
      <div>
        <FieldHelpLabel htmlFor={worthId} helpId={`${worthId}-help`} label={tf("worth")} help={tf("worth_help")} testId="rescue-schedule-worth-help" />
        <Input id={worthId} aria-describedby={`${worthId}-help`} inline startAdornment={MARKET.currencySymbol} type="number" min={0} step="any" inputMode="decimal" value={draft.worth} onChange={(e) => set({ worth: e.target.value })} data-testid="rescue-schedule-worth" className="w-full" />
      </div>
      <Select label={tf("cancel")} size="md" value={draft.cancel_minutes} onChange={(/** @type {any} */ e) => set({ cancel_minutes: Number(e.target.value) })} data-testid="rescue-schedule-cancel">
        {RESCUE_CANCEL_CUTOFFS.map(([minutes, key]) => (
          <option key={minutes} value={minutes}>{tf(`cancel_${key}`)}</option>
        ))}
      </Select>
      <RescueDayHoursRows draft={draft} set={set} />
    </div>
  );
}
