// @ts-check
/**
 * Module:   use-facet-counts
 * Purpose:  MEH-4239 — how many businesses each choice in the «סינון» panel
 *           leaves, asked of the same list the page shows. GET /producers with
 *           `facets=true` answers in the X-Facet-Counts header; `limit=1`
 *           because only the numbers are read.
 * Does NOT: decide what a missing number means (components/FilterSheet.jsx:
 *           no number is drawn), or hold the page's filters — the caller hands
 *           over the params of the list it shows.
 * Related:  backend/app/services/search_service.py facet_counts
 *
 * Asked before the panel opens (26/12, Sapir: the panel showed other choices
 * for a moment and then swapped them). The choices in the panel depend on
 * these numbers: one that leaves nothing is not offered. Asked only on open,
 * the panel drew every choice first and dropped the empty ones a second later.
 * So the numbers for the page's list are asked when the browser is idle after
 * the list changes, and at once if the panel opens before that.
 * A failure leaves the panel without numbers, and hides no choice but those only a
 * number brings in (`gate: "facet"`, MEH-4467), until one did.
 */
import { useEffect, useRef, useState } from "react";

import api from "@/lib/api";
import { axisApiParam } from "@/lib/filter-taxonomy";

const DEBOUNCE_MS = 150;
// How long an idle browser may make the ask wait, and Safari's stand-in.
const IDLE_WAIT_MS = 2000;
const IDLE_FALLBACK_MS = 300;

/**
 * @param {unknown} raw the X-Facet-Counts header
 * @returns {Record<string, number> | null}
 */
export function readFacetCounts(raw) {
  if (typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return Object.fromEntries(Object.entries(parsed).filter(([, n]) => Number.isInteger(n) && n >= 0));
  } catch {
    // garbled counts: no counts, the chips show without numbers
    return null;
  }
}

/**
 * The number for one filter axis, or null when the server sent none for it.
 * A boolean param is keyed by its name, a valued one by `name:value`.
 * @param {Record<string, number> | null | undefined} counts
 * @param {string} key
 * @returns {number | null}
 */
export function facetCountFor(counts, key) {
  const [name, value] = axisApiParam(key);
  return counts?.[value === true ? name : `${name}:${value}`] ?? null;
}

/**
 * Runs `fn` when the browser has nothing else to do, or within `IDLE_WAIT_MS`.
 * Safari has no requestIdleCallback; there a short timer stands in.
 * @param {() => void} fn
 * @returns {() => void} cancels it
 */
function whenIdle(fn) {
  if (typeof globalThis.requestIdleCallback === "function") {
    const id = globalThis.requestIdleCallback(fn, { timeout: IDLE_WAIT_MS });
    return () => globalThis.cancelIdleCallback?.(id);
  }
  const id = setTimeout(fn, IDLE_FALLBACK_MS);
  return () => clearTimeout(id);
}

/**
 * @param {boolean} open whether the panel is on screen
 * @param {Record<string, unknown> | null} params the params of the list the
 *   page shows, or null when the server cannot count that list
 * @returns {{ counts: Record<string, number> | null, settled: boolean }}
 *   `counts`: the last numbers the server gave, or null. `settled`: they are
 *   the answer for these params (or the server was asked and failed, or there
 *   is nothing to ask). FilterSheet holds its choices until the first settled
 *   answer after it opens, so it opens once, with the right choices.
 */
export function useFacetCounts(open, params) {
  const [answer, setAnswer] = useState(
    /** @type {{ for: string, counts: Record<string, number> | null, at: number, failedClosed?: boolean } | null} */ (null),
  );
  // Bumped to ask again for the same list (an open after a failure or long idle).
  const [round, setRound] = useState(0);
  const wanted = params ? JSON.stringify(params) : "";
  const openRef = useRef(open);
  const answerRef = useRef(answer);
  // Declared first, so the effects below read this render's values.
  useEffect(() => {
    openRef.current = open;
    answerRef.current = answer;
  });
  // The pending ask for `wanted`, so an open can start it at once.
  const askNow = useRef(/** @type {(() => void) | null} */ (null));
  useEffect(() => {
    if (!wanted) return undefined;
    let stale = false;
    let asked = false;
    const ask = () => {
      if (asked) return;
      asked = true;
      if (askNow.current === ask) askNow.current = null;
      askShared(wanted, round)
        .then((counts) => { if (!stale) setAnswer({ for: wanted, counts, at: Date.now() }); })
        .catch(() => {
          // A prefetch that failed is asked again when the panel opens, so it
          // does not settle the panel; a failure in an open panel does.
          if (!stale) setAnswer({ for: wanted, counts: null, at: Date.now(), failedClosed: !openRef.current });
        });
    };
    askNow.current = ask;
    // In an open panel, one request for a run of quick taps, like the list's
    // own debounce on /map. Behind a closed one, when the page is idle.
    let cancel;
    if (openRef.current) {
      const timer = setTimeout(ask, DEBOUNCE_MS);
      cancel = () => clearTimeout(timer);
    } else {
      cancel = whenIdle(ask);
    }
    return () => {
      stale = true;
      cancel();
      if (askNow.current === ask) askNow.current = null;
    };
  }, [wanted, round]);
  useEffect(() => {
    if (!open) return;
    if (askNow.current) {
      askNow.current();
      return;
    }
    // Asked before: once more if that failed (held, as on a first open) or
    // is old (the old numbers stay up meanwhile).
    const last = answerRef.current;
    if (!last || last.for !== wanted) return;
    if (last.failedClosed || Date.now() - last.at > FRESH_MS) setRound((n) => n + 1);
    // Only an open asks again, not a change of list (the effect above does).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only an open asks again, a change of list is the effect above
  }, [open]);
  if (!wanted) return { counts: null, settled: true };
  // The last numbers stay up while the next ones load, so a tap does not
  // blink them all away.
  return { counts: answer?.counts ?? null, settled: answer?.for === wanted && !answer.failedClosed };
}

// How long numbers count as fresh for a panel that opens again.
const FRESH_MS = 60_000;
// /map draws two bars (phone and desktop shells), each with this hook: one
// request per list serves both, as long as it is this recent.
const SHARE_MS = 5000;
/** @type {Map<string, { at: number, answer: Promise<Record<string, number> | null> }>} */
const shared = new Map();

/**
 * One GET for a list's numbers, shared by every caller that asks for the same
 * list within `SHARE_MS`.
 * @param {string} wanted the list's params, as JSON
 * @param {number} round a new round never reuses an older answer
 */
function askShared(wanted, round) {
  const key = `${round}|${wanted}`;
  const now = Date.now();
  for (const [k, v] of shared) if (now - v.at > SHARE_MS) shared.delete(k);
  const hit = shared.get(key);
  if (hit) return hit.answer;
  const answer = api
    .get("/producers", { params: { ...JSON.parse(wanted), facets: true, limit: 1, offset: 0 } })
    .then((res) => readFacetCounts(res.headers?.["x-facet-counts"]));
  shared.set(key, { at: now, answer });
  // A failure is not shared: the next caller asks again.
  answer.catch(() => shared.delete(key));
  return answer;
}

/** Tests only: forget the shared answers. */
export function resetFacetCountsShare() {
  shared.clear();
}

// How long an open panel waits for its numbers before it shows every choice.
const HOLD_MAX_MS = 3000;

/**
 * Whether the panel holds its choices back: from the moment it opens until
 * the first settled answer (26/12). Drawing every choice and then dropping
 * the ones that leave nothing looked like another panel being swapped in.
 * Once the answer has come, a tap that asks again does not hold: the old
 * choices stay until the new ones come, as before. A slow server is waited
 * for `HOLD_MAX_MS`; then every choice is shown, as with a failure, and the
 * panel takes no numbers until it closes, so a late answer moves nothing.
 * @param {boolean} open
 * @param {boolean} settled the `settled` of useFacetCounts
 * @returns {"hold" | "gave-up" | "show"}
 */
export function useHoldChoices(open, settled) {
  const [seen, setSeen] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);
  if (!open && (seen || gaveUp)) {
    setSeen(false);
    setGaveUp(false);
  }
  if (open && settled && !seen) setSeen(true);
  const holding = open && !settled && !seen && !gaveUp;
  useEffect(() => {
    if (!holding) return undefined;
    const timer = setTimeout(() => setGaveUp(true), HOLD_MAX_MS);
    return () => clearTimeout(timer);
  }, [holding]);
  if (holding) return "hold";
  return open && gaveUp ? "gave-up" : "show";
}
