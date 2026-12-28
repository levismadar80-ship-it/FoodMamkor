// @ts-check
"use client";
/**
 * Module:   use-history-step
 * Purpose:  Makes the phone's own Back (the browser button, the iPhone swipe,
 *           Android's back) return to the previous step of a screen whose
 *           steps live in React state, instead of leaving the page.
 * Touches:  window.history (pushState / back on the SAME path, a query only),
 *           the popstate event.
 * Does NOT: change the route (MEH-3463: a route change goes through the
 *           router), keep the step across a reload (the screen's own resume
 *           logic decides that), or move a step the screen changes by itself
 *           (sign-in, resume, a finished send): those keep their plain setter.
 * Related:  Next 16 docs, app/getting-started/linking-and-navigating.md
 *           «window.history.pushState» (syncs with useSearchParams);
 *           __tests__/NoHandWrittenRouteChangeGuard.test.js (QUERY_ONLY_PUSH).
 * History:  Sapir 22/12/2026: «למה יש כאן כפתור חזרה ולא עובד החזרה הרגילה»
 *           on the business sign-up (MEH-2857 follow-up).
 *
 * Usage: `const goTo = useHistoryStep({ key: "step", step, setStep })`
 * and pass `goTo` wherever a VISITOR moves between steps (Next, «חזרה»).
 * Moving forward adds one history entry `?step=<n>`; the screen's own «חזרה»
 * to the step just before goes back through history, so the stack never
 * grows on back-and-forth; the phone's Back shows the step of the entry it
 * lands on. `isLocked(step)` keeps a finished screen (a sent form) in place:
 * a Back there leaves the page at once, past the form's own entries.
 * `onPop` runs when the phone's Back moved the step (clear a step's error).
 *
 * A page React keeps alive (cacheComponents) comes back with this hook's list
 * and a different place in the history: the list is checked against the
 * address before it is trusted, so «חזרה» never leaves the screen.
 */
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

/**
 * @template T
 * @param {{
 *   key: string,
 *   step: T,
 *   setStep: (s: T) => void,
 *   parse?: (raw: string) => T | null,
 *   isLocked?: (s: T) => boolean,
 *   onPop?: () => void,
 * }} opts
 * @returns {(next: T) => void}
 */
export function useHistoryStep({ key, step, setStep, parse = defaultParse, isLocked = NEVER, onPop: onPopped }) {
  // The step of each history entry this screen made: [0] is the entry it
  // opened on (no key in the address; filled with the step the visitor left
  // it from, since sign-in or a resume can move the first step by itself),
  // then one per step forward. `at` is the entry on screen.
  const entries = useRef(/** @type {string[]} */ ([]));
  const at = useRef(0);
  // An in-app «חזרה» calls history.back(), whose popstate arrives a moment
  // later. Until it does, that pop is ours (not the visitor's Back) and a step
  // forward waits for it, so the two never cross.
  const ownPops = useRef(0);
  const waiting = useRef(/** @type {string | null} */ (null));
  // The page these entries belong to: a pop that lands on another page is
  // not a step of this screen.
  const page = useRef("");
  const stepRef = useRef(step);
  const onPoppedRef = useRef(onPopped);
  const parseRef = useRef(parse);
  const isLockedRef = useRef(isLocked);
  useLayoutEffect(() => {
    stepRef.current = step;
    onPoppedRef.current = onPopped;
    parseRef.current = parse;
    isLockedRef.current = isLocked;
  }, [step, onPopped, parse, isLocked]);

  // Runs on load, and again when a kept-alive page is shown. The key in the
  // address either names a step of the list (Back or Forward returned to it):
  // show that step; or it is left from an earlier visit (a reload, a shared
  // link): drop it, the screen starts where its own logic says. After a tick,
  // so Next has put its own state on the entry first and keeps it.
  useEffect(() => {
    page.current = window.location.pathname;
    const timer = setTimeout(() => {
      const url = new URL(window.location.href);
      const value = url.searchParams.get(key);
      if (value === null) return;
      const list = entries.current;
      const found = list[at.current] === value ? at.current : list.lastIndexOf(value);
      if (found > 0) {
        at.current = found;
        const shown = parseRef.current(value);
        if (value !== String(stepRef.current) && shown !== null && shown !== undefined && !isLockedRef.current(stepRef.current)) setStep(shown);
        return;
      }
      url.searchParams.delete(key);
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    }, 0);
    return () => clearTimeout(timer);
  }, [key, setStep]);

  const push = useCallback(
    /** @param {string} raw */
    (raw) => {
      const list = entries.current;
      const params = new URLSearchParams(window.location.search);
      params.set(key, raw);
      // MEH-3463: same path, a new query only; Next keeps useSearchParams in
      // step with it (documented native-history integration).
      window.history.pushState(null, "", `${window.location.pathname}?${params}${window.location.hash}`);
      list.splice(at.current + 1, list.length, raw);
      at.current += 1;
      page.current = window.location.pathname;
    },
    [key],
  );

  useEffect(() => {
    const onPop = (/** @type {PopStateEvent} */ event) => {
      const list = entries.current;
      if (!list.length) {
        // After a reload in the middle, the steps made before it are still in
        // the history but not on the screen: step over them, so the press
        // is not spent on an address nothing on the screen follows.
        const leftover = window.location.pathname === page.current && new URL(window.location.href).searchParams.has(key);
        // Two stacks can meet on one entry (?way=form&step=2): one press, one
        // step back, whichever of them sees it first.
        if (leftover && !steppedOver.has(event)) {
          steppedOver.add(event);
          window.history.back();
        }
        return;
      }
      if (ownPops.current > 0) {
        ownPops.current -= 1;
        if (ownPops.current === 0 && waiting.current !== null) {
          const raw = waiting.current;
          waiting.current = null;
          push(raw);
        }
        return;
      }
      if (window.location.pathname !== page.current) return;
      const value = new URL(window.location.href).searchParams.get(key) ?? list[0];
      // The same step's entry: a dialog over it was closed by this press
      // (lib/use-back-closes.js), or a #section link was undone.
      if (list[at.current] === value) return;
      if (list[at.current - 1] === value) at.current -= 1;
      else if (list[at.current + 1] === value) at.current += 1;
      if (isLockedRef.current(stepRef.current)) {
        // The form is sent: its steps are no place to return to, so this
        // press leaves the page instead of being spent on each of them.
        // `at` starts over: entries another screen of this page left below
        // (the sign-up's import screens) are that screen's to step over.
        const own = at.current + 1;
        at.current = 0;
        window.history.go(-own);
        return;
      }
      const next = parseRef.current(value);
      if (next === null || next === undefined) return;
      setStep(next);
      onPoppedRef.current?.();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [key, setStep, push]);

  return useCallback(
    (next) => {
      const raw = String(next);
      const list = entries.current;
      // Back on a page React kept alive, through a new link: the entry on
      // screen is not the one the list says, so the list starts over from it.
      const here = new URLSearchParams(window.location.search).get(key);
      const expected = at.current === 0 ? null : list[at.current];
      if (ownPops.current === 0 && here !== expected) at.current = 0;
      if (at.current === 0) list.splice(0, list.length, String(stepRef.current));
      setStep(next);
      // The screen's own «חזרה» to the entry just before: go back through
      // history, so the phone's Back after it does not land on the step the
      // visitor just left.
      if (at.current > 0 && list[at.current - 1] === raw) {
        at.current -= 1;
        ownPops.current += 1;
        waiting.current = null;
        window.history.back();
        return;
      }
      if (list[at.current] === raw) return;
      if (ownPops.current > 0) waiting.current = raw;
      else push(raw);
    },
    [key, setStep, push],
  );
}

const NEVER = () => false;

/** Back presses already passed on past an entry of an earlier load. */
const steppedOver = new WeakSet();

/** @param {string} raw */
function defaultParse(raw) {
  const n = Number(raw);
  return /** @type {any} */ (Number.isInteger(n) ? n : null);
}
