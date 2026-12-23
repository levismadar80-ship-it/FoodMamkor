// @ts-check
"use client";

/**
 * Module:   use-israel-today
 * Purpose:  Today's date on the Israel clock for anything a component draws
 *           from it («היום», «מחר», a list without yesterday's events).
 *           - Hydration uses the day the server rendered with, so the two
 *             renders agree even when the HTML was cached across midnight
 *             (MEH-3861).
 *           - Right after that, and whenever the day changes while the page
 *             is open, it is the visitor's own day (MEH-3805).
 * Does NOT: decide what a date means (lib/event-when.js, lib/rescue.js
 *           `bagDay`), or refetch anything: a caller whose data depends on the
 *           day keys its own fetch on the value this returns.
 * Related:  lib/israel-date.js `israelToday` (the clock itself),
 *           lib/render-time.js (the server's moment, from the HTML).
 * History:  MEH-3805 (creation). MEH-3861: useSyncExternalStore with the
 *           server's day as the hydration snapshot. The earlier
 *           useState(() => israelToday()) read the browser's day during
 *           hydration, and a page cached before midnight threw React 418.
 *           MEH-3987: the server's moment also arrives through
 *           `RenderTimeProvider`. Under Next `cacheComponents` a client
 *           component that reads the clock while a page is prerendered is
 *           dropped from the server HTML and drawn in the browser only; the
 *           home page lost its heading and its cards that way. With the
 *           provider nothing here reads the clock on the server, and the
 *           server render and the hydration use one and the same moment.
 */

import { createContext, createElement, useContext, useMemo, useSyncExternalStore } from "react";

import { israelToday } from "@/lib/israel-date";
import { documentRenderTime } from "@/lib/render-time";

// Once a minute is enough for a day label, and cheap: one Intl call. The
// tab coming back into view checks at once, so a phone woken at 07:00
// does not wait for the next tick.
const ISRAEL_TODAY_CHECK_MS = 60_000;

// MEH-4167: one timer and one listener for every subscriber. Each card on a
// list reads the day and the minute, so a per-subscriber timer was ~50 timers
// on /producers, all set up again whenever the list came back into view.
/** @type {Set<() => void>} */
const dayListeners = new Set();
/** @type {ReturnType<typeof setTimeout> | null} */
let dayTimer = null;

function notifyDayListeners() {
  for (const fn of [...dayListeners]) {
    try {
      fn();
    } catch (err) {
      // one subscriber's error must not stop the others' day change
      console.error(err);
    }
  }
}

// MEH-4100: the check falls on the start of a minute, so a countdown or a
// closing time turns when the clock does, not up to 59 s after it.
function armDayTimer() {
  dayTimer = setTimeout(() => {
    armDayTimer();
    notifyDayListeners();
  }, ISRAEL_TODAY_CHECK_MS - (Date.now() % ISRAEL_TODAY_CHECK_MS));
}

/** @param {() => void} onChange */
function subscribeToDayChange(onChange) {
  dayListeners.add(onChange);
  if (dayTimer === null) {
    armDayTimer();
    document.addEventListener("visibilitychange", notifyDayListeners);
  }
  return () => {
    dayListeners.delete(onChange);
    if (dayListeners.size === 0 && dayTimer !== null) {
      clearTimeout(dayTimer);
      dayTimer = null;
      document.removeEventListener("visibilitychange", notifyDayListeners);
    }
  };
}

// eslint-disable-next-line no-restricted-syntax -- MEH-3861: the store this hook reads; the rule points here
const clientDay = () => israelToday();

/** The moment the layout rendered with (an ISO string), or null outside it. */
const RenderTimeContext = createContext(/** @type {string | null} */ (null));

/**
 * Wraps the app in the root layout with the cached render time, the same
 * value the layout writes into <head>.
 *
 * @param {{ at: string, children?: import("react").ReactNode }} props
 */
export function RenderTimeProvider({ at, children }) {
  return createElement(RenderTimeContext.Provider, { value: at }, children);
}

// The day the HTML was rendered with: from the provider on the server and
// while hydrating; from the <head> tag when there is no provider; the clock
// only when there is neither (a component rendered alone in a test).
/** @param {string | null} provided */
function serverDay(provided) {
  const at = provided ? new Date(provided) : documentRenderTime();
  // eslint-disable-next-line no-restricted-syntax -- MEH-3861: the server's own day, or no tag (a test)
  return at && !Number.isNaN(at.getTime()) ? israelToday(at) : israelToday();
}

// The browser's clock to the minute: a snapshot has to be the same value
// between two reads, and nothing drawn from "now" here is finer than that.
const clientMinute = () => Math.floor(Date.now() / ISRAEL_TODAY_CHECK_MS) * ISRAEL_TODAY_CHECK_MS;

/** @param {string | null} provided */
function serverMinute(provided) {
  const at = provided ? Date.parse(provided) : (documentRenderTime()?.getTime() ?? NaN);
  return Number.isNaN(at) ? clientMinute() : at;
}

/**
 * "Now" for anything a component decides by the clock while rendering (is
 * this certificate still valid, is this order past). The server render and
 * the hydration use the layout's render time; after that it is the visitor's
 * own clock, to the minute. Never `new Date()` in a component body: under
 * `cacheComponents` that drops the component from the server HTML.
 *
 * @returns {Date}
 */
export function useNow() {
  const provided = useContext(RenderTimeContext);
  const ms = useSyncExternalStore(subscribeToDayChange, clientMinute, () => serverMinute(provided));
  return useMemo(() => new Date(ms), [ms]);
}

/**
 * @returns {string} `YYYY-MM-DD` in Israel, updated when the day changes.
 */
export default function useIsraelToday() {
  const provided = useContext(RenderTimeContext);
  return useSyncExternalStore(subscribeToDayChange, clientDay, () => serverDay(provided));
}
