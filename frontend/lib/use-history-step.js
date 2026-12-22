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
 * lands on. `isLocked(step)` keeps a finished screen (a sent form) in place.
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
 * }} opts
 * @returns {(next: T) => void}
 */
export function useHistoryStep({ key, step, setStep, parse = defaultParse, isLocked = NEVER }) {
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
  const stepRef = useRef(step);
  useLayoutEffect(() => {
    stepRef.current = step;
  }, [step]);

  // A key left in the address from an earlier visit (a reload, a shared
  // link) is dropped: the screen starts where its own logic says.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has(key)) {
      url.searchParams.delete(key);
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
  }, [key]);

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
    },
    [key],
  );

  useEffect(() => {
    const onPop = () => {
      const list = entries.current;
      if (!list.length) return;
      if (ownPops.current > 0) {
        ownPops.current -= 1;
        if (ownPops.current === 0 && waiting.current !== null) {
          const raw = waiting.current;
          waiting.current = null;
          push(raw);
        }
        return;
      }
      const value = new URL(window.location.href).searchParams.get(key) ?? list[0];
      if (list[at.current - 1] === value) at.current -= 1;
      else if (list[at.current + 1] === value) at.current += 1;
      if (isLocked(stepRef.current)) return;
      const next = parse(value);
      if (next !== null && next !== undefined) setStep(next);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [key, parse, isLocked, setStep, push]);

  return useCallback(
    (next) => {
      const raw = String(next);
      const list = entries.current;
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
    [setStep, push],
  );
}

const NEVER = () => false;

/** @param {string} raw */
function defaultParse(raw) {
  const n = Number(raw);
  return /** @type {any} */ (Number.isInteger(n) ? n : null);
}
