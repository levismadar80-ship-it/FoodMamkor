// @ts-check
"use client";
/**
 * Module:   RescueScheduleForm
 * Purpose:  The weekly surprise-bag schedule page. One pickup point: its form.
 *           Several: one card per schedule with the points that share it, and
 *           one form for the points picked (beside the list on a computer, in
 *           its place on a phone). Under them, closed until asked for: the
 *           coming days and «חג או חופשה».
 * Does NOT: publish a bag (the server does, on save and every hour) or cancel
 *           one already up. Tomorrow is skipped on the bags screen
 *           (RescueScheduleStrip), which also cancels its bag.
 * Related:  components/dashboard/RescueRoutineEditor.jsx · lib/rescue-routine.js ·
 *           backend/app/routers/rescue.py (schedule routes) ·
 *           app/[locale]/producer/dashboard/rescue/schedule/page.js (the page)
 * History:  MEH-3703 (creation; a full form per point) · several branches
 *           (04/12) «copy to the others» · MEH-4480 (one form for all of them).
 */
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowRight } from "@phosphor-icons/react";
import RescueDisclosure from "@/components/dashboard/RescueDisclosure";
import RescueHoliday from "@/components/dashboard/RescueHoliday";
import RescueRoutineEditor from "@/components/dashboard/RescueRoutineEditor";
import RescueRoutineList from "@/components/dashboard/RescueRoutineList";
import RescueUpcomingDays from "@/components/dashboard/RescueUpcomingDays";
import { SkeletonRows } from "@/components/Skeleton";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import Pressable from "@/components/ui/Pressable";
import { Link as LocaleLink } from "@/i18n/navigation";
import api from "@/lib/api";
import { ListMySchedulesProducersMeRescueSchedulesGetResponse as SchedulesOut } from "@/lib/generated/api.zod";
import { dayMonth, groupRoutines, placeOf, pointId, upcomingSkips } from "@/lib/rescue-routine";
import useBackCloses from "@/lib/use-back-closes";
import useIsraelToday from "@/lib/use-israel-today";
import { useKeyedRead } from "@/lib/use-keyed-read";

const LOCATIONS = "/producer/dashboard/edit#locations";

async function readSchedules() {
  const r = await api.get("/producers/me/rescue/schedules");
  // Rule 19: the shape is checked before it is read.
  return /** @type {any[]} */ (SchedulesOut.parse(r.data));
}

/** @param {{ today?: string }} props */
export default function RescueScheduleForm({ today }) {
  const t = useTranslations("rescue.schedule");
  const tShared = useTranslations();
  const [attempt, setAttempt] = useState(0);
  const fallbackDay = useIsraelToday(); // MEH-3861: when no `today` is passed
  const { data: rows, error: failed, setData: setRows } = useKeyedRead(`rescue-schedules:${attempt}`, readSchedules);
  const load = () => setAttempt((n) => n + 1);

  if (failed) {
    return (
      <div className="space-y-3">
        <InlineMessage tone="error">{t("failed")}</InlineMessage>
        <Button variant="outlined" size="sm" onClick={load} data-testid="rescue-schedule-reload">{tShared("error.retry")}</Button>
      </div>
    );
  }
  if (!rows) return <div data-route-loader=""><SkeletonRows label={tShared("a11y.loading")} testId="rescue-schedule-loading" /></div>;
  if (!rows.some((r) => r.exact)) {
    return (
      <div className="space-y-3" data-testid="rescue-schedule-no-points">
        <p className="text-sm text-text">{t("no_points")}</p>
        <LocaleLink href={LOCATIONS} className="inline-flex items-center min-h-touch text-primary underline font-medium">{t("no_points_cta")}</LocaleLink>
      </div>
    );
  }
  const merge = (/** @type {any[]} */ next) =>
    setRows((all) => (all || []).map((r) => next.find((n) => pointId(n) === pointId(r)) || r));
  // A skip changes only the skipped days. Its answer may come after a save's,
  // still holding the schedule from before it.
  const mergeSkips = (/** @type {any[]} */ next) =>
    setRows((all) => (all || []).map((r) => {
      const skips = next.find((n) => pointId(n) === pointId(r))?.schedule?.skip_dates;
      return r.schedule && skips ? { ...r, schedule: { ...r.schedule, skip_dates: skips } } : r;
    }));
  // Kept as they are when this read fails too: the form still says who did not take it.
  const reread = () => readSchedules().then(merge, () => {});
  return <Schedules rows={rows} today={today || fallbackDay} onRows={merge} onSkips={mergeSkips} onReread={reread} />;
}

/** @param {{ rows: any[], today: string, onRows: (rows: any[]) => void, onSkips: (rows: any[]) => void, onReread: () => Promise<void> }} props */
function Schedules({ rows, today, onRows, onSkips, onReread }) {
  const t = useTranslations("rescue.schedule");
  const { groups, empty, inexact } = groupRoutines(rows);
  const exact = rows.filter((r) => r.exact);
  const [only] = exact;
  const single = exact.length === 1;
  const [editing, setEditing] = useState(/** @type {{ points: string[], origin: string[] } | null} */ (null));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false); // a save is on its way: the form stays until it says who took it
  const list = useRef(/** @type {HTMLDivElement | null} */ (null));
  const from = useRef(""); // the point whose button opened the form

  const open = (/** @type {any[]} */ points, /** @type {any[]} */ origin) => {
    setNote("");
    from.current = pointId(points[0]);
    setEditing({ points: points.map(pointId), origin: origin.map(pointId) });
  };
  const close = (/** @type {string} */ said = "") => {
    setEditing(null);
    setNote(said);
  };
  const leave = () => {
    if (!busy) close();
  };
  useBackCloses(editing !== null, leave);
  // Closed: the focus goes to what the save said, or back to the button. In the
  // commit that removes the form (a layout effect): the pressed button is gone,
  // and a passive effect left the focus on <body> until it ran.
  useLayoutEffect(() => {
    if (editing || !from.current) return;
    const at = note ? "[data-testid=rescue-schedule-note]" : `[data-points~="${from.current}"]`;
    /** @type {HTMLElement | null | undefined} */ (list.current?.querySelector(at))?.focus();
    from.current = "";
  }, [editing, note]);

  const rest = (
    <>
      <Extras rows={exact} named={!single} today={today} onRows={onSkips} />
      {inexact.length > 0 && (
        <div data-testid="rescue-schedule-not-exact">
          <p className="text-sm text-fg-muted">{t("inexact", { n: inexact.length, places: inexact.map(placeOf).join(", ") })}</p>
          <LocationsLink />
        </div>
      )}
    </>
  );
  if (single) {
    return (
      <div className="space-y-4">
        <RescueRoutineEditor rows={exact} points={[pointId(only)]} origin={only.schedule ? [pointId(only)] : []} single title={inexact.length ? t("title_place", { place: placeOf(only) }) : t("title_plain")} onRows={onRows} onReread={onReread} />
        {rest}
      </div>
    );
  }
  return (
    <div className={editing ? "grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start" : ""} data-schedule-editing={editing ? "" : undefined}>
      {editing && (
        <div>
          <Pressable tapArea disabled={busy} onClick={leave} data-testid="rescue-schedule-back" className="lg:hidden mb-3 inline-flex items-center gap-1 text-sm rounded-sm text-primary focus-ring">
            <ArrowRight size={16} weight="bold" aria-hidden="true" className="ltr:rotate-180" />
            {t("back")}
          </Pressable>
          <RescueRoutineEditor key={editing.points.join()} rows={exact} points={editing.points} origin={editing.origin} single={false} onRows={onRows} onReread={onReread} onDone={close} onBusy={setBusy} />
        </div>
      )}
      <div ref={list} className={`space-y-4 ${editing ? "max-lg:hidden" : ""}`} data-testid="rescue-schedule-list">
        {note && <InlineMessage tone="success" tabIndex={-1} className="focus:outline-none scroll-mt-32" data-testid="rescue-schedule-note">{note}</InlineMessage>}
        <RescueRoutineList groups={groups} empty={empty} busy={busy} onEdit={open} />
        {rest}
      </div>
    </div>
  );
}

function LocationsLink() {
  const t = useTranslations("rescue.dashboard");
  return (
    <LocaleLink href={LOCATIONS} className="inline-flex items-center min-h-touch text-sm font-medium text-primary underline underline-offset-2 focus-ring rounded-sm">
      {t("pickup_note_pointer_link")}
    </LocaleLink>
  );
}

/** The two rows under the schedules; none while no point has one. @param {{ rows: any[], named: boolean, today: string, onRows: (rows: any[]) => void }} props */
function Extras({ rows, named, today, onRows }) {
  const t = useTranslations("rescue.schedule");
  const longDays = useTranslations("product_weekdays")("days_long").split(",");
  const [open, setOpen] = useState({ days: false, holiday: false });
  const withRoutine = rows.filter((r) => r.schedule);
  const running = withRoutine.filter((r) => !r.schedule.paused);
  if (withRoutine.length === 0) return null;

  const skips = upcomingSkips(running, today);
  const days = [...new Set(skips.map((s) => s.day))];
  // One skipped day is named, with its points when only some of them skip it.
  const places = named && skips.length < running.length ? skips.map((s) => placeOf(s.row)) : [];
  const one = () => t("upcoming_sub", { list: [`${longDays[skips[0].weekday]} ${dayMonth(days[0])}`, ...places].join(", ") });
  const skipped = days.length === 1 ? one() : t("upcoming_sub_count", { n: days.length });
  return (
    <div className="bg-surface-card border border-border rounded-md px-4 divide-y divide-border">
      {running.length > 0 && (
        <RescueDisclosure title={t("upcoming_title")} sub={days.length ? skipped : undefined} open={open.days} onToggle={() => setOpen((o) => ({ ...o, days: !o.days }))} testId="rescue-schedule-upcoming-toggle" className="py-2">
          <RescueUpcomingDays rows={running} named={named} today={today} onRows={onRows} />
        </RescueDisclosure>
      )}
      <RescueDisclosure title={t("holiday_title")} sub={withRoutine.length > 1 ? t("holiday_sub") : undefined} open={open.holiday} onToggle={() => setOpen((o) => ({ ...o, holiday: !o.holiday }))} testId="rescue-holiday-toggle" className="py-2">
        <RescueHoliday rows={rows} today={today} onRows={onRows} />
      </RescueDisclosure>
    </div>
  );
}
