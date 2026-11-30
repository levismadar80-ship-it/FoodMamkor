// @ts-check
"use client";

/**
 * Module:   use-experiences-nav-gate
 * Purpose:  MEH-1918 — decide whether the "חוויות" link appears in the nav.
 *           It appears only once the surface has real supply, so a reader who
 *           follows it never lands on a near-empty shelf.
 * Does NOT: render anything, and does NOT decide WHERE the link goes — Header
 *           and Footer each own their own markup. (It used to say it never
 *           gates the BottomNav; since MEH-2965 it is one of the four reads
 *           behind the pill's «אירועים» tab.)
 * Related:  backend/app/routers/experiences.py (`GET /experiences/count`, the
 *           one predicate this reads), components/Header.jsx +
 *           components/Footer.jsx (the two consumers).
 *
 * Why a hook and not the fetch inlined twice: Header and Footer both need the
 * same answer on the same page load, and two copies of a cache-plus-fetch
 * would be two owners of one piece of state — the exact smell
 * .claude/rules/workflow.md catalogues. One definition, two callers, one
 * network request per session.
 */

import { useEffect, useLayoutEffect, useState } from "react";
import { z } from "zod";

import api from "@/lib/api";
import { initialGateState, settleTo, useServerNavSupply } from "@/lib/nav-supply-context";
import { EXPERIENCES_NAV_THRESHOLD } from "@/lib/nav-supply-rules";

// MEH-3809: a cached answer lands before the first paint (as use-hub-nav-gate.js,
// MEH-3049), so the Header's held place never paints and then goes.
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Below this many upcoming public experiences the link stays hidden.
 *
 * MEH-1918: three is the point at which the page reads as a shelf rather than
 * as an accident. Marketplace cold-start convention — density before exposure;
 * a thin shelf on a first visit costs more trust than a missing link does.
 */
// MEH-4060: the number lives in lib/nav-supply-rules.js, where the server can
// read it too; re-exported so existing imports keep working.
export { EXPERIENCES_NAV_THRESHOLD };

const CACHE_KEY = "meh_experiences_count";
const TTL_MS = 60 * 60 * 1000; // 1h — supply moves in days, not seconds.

// Rule 19: validate before consuming. A malformed body must fail the parse and
// take the fail-closed path, never reach a `>=` comparison as `undefined`
// (which is silently false, i.e. right answer, wrong reason).
const CountSchema = z.object({ count: z.number().int().nonnegative() });

function readCache() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- nav-link cache, read in a layout effect before the first paint (MEH-2965)
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.count !== "number" || typeof parsed?.at !== "number") return null;
    if (Date.now() - parsed.at > TTL_MS) return null;
    return parsed.count;
  } catch {
    // Private mode, quota, or a hand-edited value — treat as a cache miss and
    // fetch. Never as an error: a broken cache must not hide the link.
    return null;
  }
}

function writeCache(count) {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ count, at: Date.now() }));
  } catch {
    // Caching is an optimisation. Failing to cache is not failing.
  }
}

// MEH-2965: one request per page load, however many consumers mount — the
// "one network request per session" the header above promises was only true
// AFTER the first response landed. Header, Footer and BottomNav mount in the
// same commit and each missed the cache. Shared while in flight, dropped when
// settled. Resolves to the count, or null when there is none to give.
let inFlight = null;
/** Test seam: forget a request still in flight (a suite's never-settling stub
 *  would otherwise answer every later case in the same module instance). */
export function resetExperiencesNavGateRequest() {
  inFlight = null;
}
function loadCount() {
  if (!inFlight) {
    inFlight = api
      .get("/experiences/count")
      .then((res) => {
        const parsed = CountSchema.safeParse(res?.data);
        if (!parsed.success) return null; // stays hidden
        writeCache(parsed.data.count);
        return parsed.data.count;
      })
      // Deliberately silent: a hidden nav link is not a user-facing error,
      // and a toast here would surface an infrastructure hiccup as though
      // the reader had done something wrong.
      .catch(() => null)
      .finally(() => {
        inFlight = null;
      });
  }
  return inFlight;
}

/**
 * @returns {boolean} whether the nav should show the experiences link.
 *
 * FAIL-CLOSED, in three senses, and all three matter:
 *   - it starts from the server's answer (MEH-4060), or `false` when there is
 *     none, so the server pass and the first client render agree and the link
 *     cannot flash in and out during hydration;
 *   - a network error, a non-2xx, or a body that fails the schema leaves it
 *     where it started (the server's answer, else `false`) — a link we cannot
 *     justify is not shown;
 *   - an unmounted component never sets state, so a slow response after a
 *     route change is dropped rather than warned about.
 */
export function useExperiencesNavGate() {
  return useExperiencesNavGateState().visible;
}

/**
 * @returns {{ visible: boolean, settled: boolean }}
 * MEH-3809: `settled` is true once the answer is known (the server's, the
 * cache, a response, or a failure, which keeps the server's answer or stays
 * hidden). The Header holds the link's place while it is
 * not, so a link arriving late does not wrap the row and push the page down.
 */
export function useExperiencesNavGateState() {
  // MEH-4060: the server's answer is the first frame; the browser's own read
  // then confirms or corrects it (see lib/use-events-nav-gate.js).
  const server = useServerNavSupply("experiences");
  const [state, setState] = useState(() => initialGateState(server));

  useIsomorphicLayoutEffect(() => {
    let alive = true;

    const cached = readCache();
    if (cached !== null) {
      setState(settleTo(cached >= EXPERIENCES_NAV_THRESHOLD));
      return () => {
        alive = false;
      };
    }

    loadCount().then((count) => {
      if (!alive) return;
      setState(settleTo(count === null ? (server ?? false) : count >= EXPERIENCES_NAV_THRESHOLD));
    });

    return () => {
      alive = false;
    };
  }, [server]);

  return state;
}
