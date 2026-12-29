// @ts-check
/**
 * Module:   rescue-routine
 * Purpose:  What the weekly surprise-bag schedule screen shows and sends,
 *           worked out from the points the server returns: points with the same
 *           routine as one group, the body of a save, which points a save
 *           replaces or drops, the coming days, the skipped runs.
 * Does NOT: call the server or hold copy (components/dashboard/RescueRoutine*).
 * Related:  components/dashboard/RescueScheduleForm.jsx ·
 *           backend/app/services/rescue_schedule.py
 * History:  MEH-3703 (the helpers, taken out of RescueScheduleForm.jsx) ·
 *           MEH-4480 (groups, one form for several points).
 */
import { agorotToShekels } from "@/lib/money";
import { addDays } from "@/lib/order-date";
import { agorotFromInput } from "@/lib/product-orders";
import { RESCUE_MAX_QTY, RESCUE_SKIP_DAYS_AHEAD } from "@/lib/rescue";
import SHARED from "@/lib/server-constants.json";

/**
 * The form's state. Quantity and price hold the input's text while it is
 * being typed (it may be empty); the save turns them into numbers.
 * @typedef {{ weekday: number, pickup_start: string, pickup_end: string, qty: number | string }} DayHours
 * @typedef {{ weekdays: number, pickup_start: string, pickup_end: string, cancel_minutes: number, qty: number | string, price: number | string, worth: number | string, day_hours: DayHours[] }} Draft
 * @typedef {{ rows: any[], schedule: any }} RoutineGroup points that hold the same routine
 */

/** @type {Draft} */
const ROUTINE_DEFAULTS = { weekdays: 0, pickup_start: "18:00", pickup_end: "20:00", cancel_minutes: 30, qty: 4, price: 15, worth: "", day_hours: [] };
export const EVERY_DAY = 127;

/** The first day a holiday may start (tomorrow is the bags screen's) and how far
 * ahead it may end: HOLIDAY_FIRST_DAY and HOLIDAY_DAYS_AHEAD in
 * backend/app/schemas/rescue_schedule.py. */
export const HOLIDAY_FIRST_DAY = SHARED.rescue_holiday_first_day;
export const HOLIDAY_DAYS_AHEAD = SHARED.rescue_holiday_days_ahead;
// Tomorrow is skipped on the bags screen; the list here starts the day after.
const FIRST_LISTED = 2;

/** @param {any} row */
export const pointId = (row) => String(row.producer_location_id);
/** @param {any} row */
export const placeOf = (row) => row.label || row.address || row.city || "";
/** dd/mm of an ISO day. @param {string} d */
export const dayMonth = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
/** 0 (Sunday) to 6. @param {string} day */
const weekdayOf = (day) => new Date(`${day}T12:00:00Z`).getUTCDay();

/** The day rows a save sends: only days still on the routine, by weekday, numbers as numbers.
 * @param {DayHours[]} rows @param {number} mask */
function dayHoursBody(rows, mask) {
  return rows
    .filter((d) => (mask & d.weekday) !== 0)
    .sort((a, b) => a.weekday - b.weekday)
    .map((d) => ({ weekday: d.weekday, pickup_start: d.pickup_start, pickup_end: d.pickup_end, qty: Number(d.qty) }));
}

/**
 * The routine as the save route takes it, without the days skipped: a skip
 * belongs to one point, and the server keeps it through a save.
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

/** @param {any} schedule @returns {Draft} */
export function draftOf(schedule) {
  if (!schedule) return { ...ROUTINE_DEFAULTS };
  return {
    weekdays: schedule.weekdays,
    pickup_start: schedule.pickup_start,
    pickup_end: schedule.pickup_end,
    cancel_minutes: schedule.cancel_minutes,
    qty: schedule.qty,
    price: agorotToShekels(schedule.price_agorot),
    worth: typeof schedule.value_min_agorot === "number" ? agorotToShekels(schedule.value_min_agorot) : "",
    day_hours: (schedule.day_hours || []).map((/** @type {DayHours} */ d) => ({ ...d })),
  };
}

/** What the fields say, as a save body. @param {Draft} draft @param {boolean} paused */
export function draftBody(draft, paused) {
  const price = agorotFromInput(draft.price) ?? 0; // draftProblem already refused an empty or unreadable one
  const worth = agorotFromInput(draft.worth) || 0;
  return {
    weekdays: draft.weekdays,
    pickup_start: draft.pickup_start,
    pickup_end: draft.pickup_end,
    cancel_minutes: Number(draft.cancel_minutes),
    qty: Number(draft.qty),
    price_agorot: price,
    // Buyers see a worth only above the price (worthAgorot), so one at or
    // below it is cleared rather than stored (as on the publish form).
    value_min_agorot: worth > price ? worth : null,
    value_max_agorot: null,
    paused,
    day_hours: dayHoursBody(draft.day_hours, draft.weekdays),
  };
}

/** What in the days, hours or numbers the server would refuse. @param {{ pickup_start: string, pickup_end: string, qty: number | string }} d */
function lineProblem(d) {
  const qty = Number(d.qty);
  if (!Number.isInteger(qty) || qty < 1 || qty > RESCUE_MAX_QTY) return "bad_qty";
  return d.pickup_end <= d.pickup_start ? "bad_window" : null;
}

/**
 * The first thing that keeps the fields from being saved, or null.
 * @param {Draft} draft
 * @returns {{ key: "none_picked" | "bad_qty" | "bad_price" | "bad_window", weekday?: number } | null} weekday: the bit of the day whose own row is wrong
 */
export function draftProblem(draft) {
  if (draft.weekdays === 0) return { key: "none_picked" };
  const price = agorotFromInput(draft.price);
  if (price === null || Number.isNaN(price)) return { key: "bad_price" };
  const main = lineProblem(draft);
  if (main) return { key: main };
  for (const d of draft.day_hours.filter((x) => (draft.weekdays & x.weekday) !== 0)) {
    const own = lineProblem(d);
    if (own) return { key: own, weekday: d.weekday };
  }
  return null;
}

/** Two routines a customer and the owner see as the same. The top of a worth
 * range no form sets does not split a group. @param {any} schedule */
const routineKey = (schedule) => JSON.stringify({ ...routineBody(schedule), value_max_agorot: null });

/** @param {any} schedule @param {Draft} draft @param {boolean} paused */
const holdsDraft = (schedule, draft, paused) => routineKey(schedule) === JSON.stringify(draftBody(draft, paused));

/**
 * Points with the same routine in one group, in the order of the first point.
 * @param {any[]} rows
 * @returns {{ groups: RoutineGroup[], empty: any[], inexact: any[] }} `empty`: no routine yet; `inexact`: no exact address, so no bags there
 */
export function groupRoutines(rows) {
  /** @type {Map<string, RoutineGroup>} */
  const byKey = new Map();
  const exact = rows.filter((r) => r.exact);
  for (const row of exact.filter((r) => r.schedule)) {
    const key = routineKey(row.schedule);
    const group = byKey.get(key) ?? { rows: [], schedule: row.schedule };
    group.rows.push(row);
    byKey.set(key, group);
  }
  return { groups: [...byKey.values()], empty: exact.filter((r) => !r.schedule), inexact: rows.filter((r) => !r.exact) };
}

/**
 * What a save of one form does to every point.
 * @param {{ rows: any[], origin: string[], ticked: string[], draft: Draft, paused: boolean }} args
 *   origin: the points the form was opened for that hold its routine
 * @returns {{ put: any[], drop: any[], replaced: any[], stops: any[], starts: any[] }} `replaced`: holds a different
 *   routine of its own today; `stops` / `starts`: joins a paused routine, or stops being paused by joining a running one
 */
export function savePlan({ rows, origin, ticked, draft, paused }) {
  const chosen = rows.filter((r) => ticked.includes(pointId(r)));
  const drop = rows.filter((r) => r.schedule && origin.includes(pointId(r)) && !ticked.includes(pointId(r)));
  const joining = chosen.filter((r) => !origin.includes(pointId(r)));
  const changed = chosen.filter((r) => !r.schedule || !holdsDraft(r.schedule, draft, paused));
  return {
    // Nothing changed: the save still goes out, so the button always answers.
    put: changed.length || drop.length ? changed : chosen,
    drop,
    replaced: joining.filter((r) => r.schedule && !holdsDraft(r.schedule, draft, paused)),
    stops: joining.filter((r) => paused && !r.schedule?.paused),
    starts: joining.filter((r) => !paused && r.schedule?.paused),
  };
}

/**
 * The routine days from the day after tomorrow up to two weeks ahead.
 * @param {number} mask @param {string} today
 * @returns {{ day: string, weekday: number }[]}
 */
export function upcomingDays(mask, today) {
  const out = [];
  for (let n = FIRST_LISTED; n <= RESCUE_SKIP_DAYS_AHEAD; n += 1) {
    const day = addDays(today, n);
    const weekday = weekdayOf(day);
    if (mask & (1 << weekday)) out.push({ day, weekday });
  }
  return out;
}

/** A day the server says gets no bag though nobody skipped it: the business
 * rests or is closed (`closed_days`, no_bag_days in services/rescue_schedule.py).
 * @param {any} row @param {string} day */
export const isClosedDay = (row, day) => (row.closed_days || []).includes(day);

/** The listed days a point skips, one entry per point and day. @param {any[]} rows @param {string} today */
export function upcomingSkips(rows, today) {
  return rows
    .filter((r) => r.schedule && !r.schedule.paused)
    .flatMap((row) =>
      upcomingDays(row.schedule.weekdays, today)
        .filter(({ day }) => (row.schedule.skip_dates || []).includes(day) && !isClosedDay(row, day))
        .map((d) => ({ ...d, row })),
    );
}

/**
 * The skipped days of every point, from the first a holiday may touch,
 * joined into runs (one run = one «להחזיר»). A day no point works on does
 * not break a run: holidays saved before 26/12/2026 hold only the routine's
 * weekdays, and a two-week one of a Sunday-and-Wednesday routine is one run.
 * @param {any[]} rows @param {string} today
 * @returns {{ start: string, end: string }[]}
 */
export function skippedRuns(rows, today) {
  const first = addDays(today, HOLIDAY_FIRST_DAY);
  const days = [...new Set(rows.flatMap((r) => r.schedule?.skip_dates || []))].filter((d) => d >= first).sort();
  const worked = rows.reduce((mask, r) => mask | (r.schedule?.weekdays || 0), 0);
  /** @param {string} d */
  const isWorked = (d) => (worked & (1 << weekdayOf(d))) !== 0;
  const runs = [];
  for (const d of days) {
    const last = runs[runs.length - 1];
    let next = last ? addDays(last.end, 1) : null;
    while (next && next < d && !isWorked(next)) next = addDays(next, 1);
    if (last && next === d) last.end = d;
    else runs.push({ start: d, end: d });
  }
  return runs;
}
