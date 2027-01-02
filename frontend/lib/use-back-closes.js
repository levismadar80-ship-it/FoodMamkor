// @ts-check
"use client";
/**
 * Module:   use-back-closes
 * Purpose:  The phone's own Back (Android's button, the iPhone's edge swipe,
 *           the browser's ←) closes an open sheet or dialog instead of
 *           leaving the page under it (Sapir 22/12). While an overlay is open
 *           it owns one history entry on the same address; Back pops it and
 *           the overlay closes.
 * Touches:  window.history: one entry per open overlay (same address), marks
 *           in history.state (__mmOverlay, __mmSerial, __mmBelow), and a thin
 *           wrap of pushState / replaceState that keeps those marks.
 * Does NOT: change the address, focus or scroll; the overlay keeps its own
 *           Escape and focus handling (hooks/useDialogFocus.js). Steps of one
 *           screen are `lib/use-history-step.js`.
 * Related:  components/ui/Dialog.jsx and the sheets that call it;
 *           __tests__/UseBackCloses.test.jsx; ESLint
 *           structural/dialog-contract (a dialog or a dimmed page without it).
 * History:  MEH-2857 follow-up (22/12/2026, Sapir: «החזרה הרגילה לא עובדת»).
 *
 * DO NOT call history.back() when an overlay is closed by its ×, scrim or a
 * choice: a link or router.push in the same click is still loading, and the
 * popstate of that back() makes Next drop it (app-router-instance.js: a
 * restore marks the pending navigation `discarded`). Instead the entry stays
 * and is "dead" (no open overlay owns it); a Back that leaves a dead entry
 * for the one right under it steps once more, so no press goes for nothing.
 *
 * Why the wrap: a filter picked in an open sheet is written with
 * replaceState(null, …) on the sheet's own entry. That would erase the marks,
 * and Back would then return to the address without the filter. The wrap keeps
 * the marks, and Back carries the latest address down to the page's entry, so
 * Back leaves the page exactly as the × does. It is the way Sentry and PostHog
 * follow history too (no browser event tells of pushState / replaceState), and
 * works outside or inside Next's own patch, which passes a given state through.
 *
 * React Aria, Radix and Headless UI leave history alone; Android's
 * CloseWatcher closes on Back only in Chromium, and the iPhone, where Sapir
 * tests, has neither, hence the history entry.
 */
import { narrowerThan } from "@/lib/screen-widths";
import { useEffect, useLayoutEffect, useReducer, useRef } from "react";
import { useMediaQuery } from "@/lib/use-client-store";

/** @typedef {{ id: number, serial: number, close: () => void }} Open */
/** @typedef {{ id?: number, serial?: number, below?: number }} Marks */
/** @type {Open[]} */
const stack = [];
// Serials grow with time across reloads, so an entry made earlier always has
// a smaller one. Overlay ids come from the same clock: an id left in the
// history by an earlier load never matches an overlay of this one.
let lastSerial = 0;
const newSerial = () => {
  lastSerial = Math.max(lastSerial + 1, Date.now() * 1000);
  return lastSerial;
};
/** @type {Marks} the entry on screen, as we last saw it */
let cur = {};
let curHref = "";
/** @type {Record<string, any>} what Next's router last wrote on an entry of this page */
let routerState = {};

/** @param {any} state @returns {Marks} */
const marks = (state) => ({ id: state?.__mmOverlay, serial: state?.__mmSerial, below: state?.__mmBelow });
/** @param {number | undefined} id */
const isLive = (id) => id !== undefined && stack.some((o) => o.id === id);
/** @param {string} a @param {string} b */
const samePage = (a, b) => new URL(a).pathname === new URL(b).pathname;

function sync() {
  const { __mmOverlay, __mmSerial, __mmBelow, ...rest } = window.history.state ?? {};
  if (rest.__NA) routerState = rest;
  cur = { id: __mmOverlay, serial: __mmSerial, below: __mmBelow };
  curHref = window.location.href;
}

/**
 * The entry's state, with Next's part. A plain #section link makes an entry
 * with no state, which Next leaves alone on Back; a state without its __NA
 * makes it reload the page. The section is on the same page, so the router
 * state of the page is the right one for it.
 */
const entryState = () => (window.history.state?.__NA ? window.history.state : { ...routerState, ...window.history.state });

/** Close the open overlays above `serial` (all when unknown), never `keep`'s. */
function closeAbove(/** @type {number | undefined} */ serial, /** @type {number | undefined} */ keep) {
  for (const o of [...stack].reverse()) {
    if (o.id !== keep && (serial === undefined || o.serial > serial)) closeOne(o.id);
  }
}

/** @param {number | undefined} id */
function closeOne(id) {
  const i = stack.findIndex((o) => o.id === id);
  if (i !== -1) stack.splice(i, 1)[0].close();
}

function onPop() {
  const prev = cur;
  const prevHref = curHref;
  const arr = marks(window.history.state);
  // Back from an overlay's entry to the one it was opened on.
  const down =
    prev.id !== undefined && prev.below !== undefined && prev.below === arr.serial && samePage(prevHref, window.location.href);
  cur = arr;
  if (down && prevHref !== window.location.href) {
    // Before the page's own popstate listeners read the address. With no
    // state of our own, so Next's patch moves its router to this address too
    // when its listener ran first.
    window.history.replaceState(null, "", prevHref);
  }
  sync();
  if (down && !isLive(prev.id)) {
    // The visitor stood on an entry whose overlay was already closed: this
    // press is meant for what is under it.
    if (isLive(arr.id)) closeOne(arr.id);
    else window.history.back();
    return;
  }
  closeAbove(arr.serial, arr.id);
}

/** @param {any} data */
const asObject = (data) => (data && typeof data === "object" ? data : {});

function install() {
  const { history } = window;
  const replace = history.replaceState.bind(history);
  const push = history.pushState.bind(history);
  history.replaceState = (data, unused, url) => {
    // A listener that runs before ours can make React commit, and Next then
    // rewrites the entry inside the same popstate (measured 22/12 in the
    // build: the press was lost). onPop is still to come and needs the entry
    // the visitor left, so this write must not look like a known one.
    const popPending = marks(history.state).serial !== cur.serial;
    const { __mmOverlay, __mmSerial, __mmBelow } = history.state ?? {};
    const next = url ? new URL(url, window.location.href).href : window.location.href;
    // Another page took the entry's place: it is no overlay's entry any more.
    const kept = samePage(next, window.location.href) ? { __mmOverlay, __mmSerial, __mmBelow } : { __mmSerial };
    const mine = Object.fromEntries(Object.entries(kept).filter(([, v]) => v !== undefined));
    replace(Object.keys(mine).length ? { ...mine, ...asObject(data) } : data, unused, url);
    if (!popPending) sync();
  };
  history.pushState = (data, unused, url) => {
    const state = asObject(data);
    const own = state.__mmSerial !== undefined && state.__mmSerial !== history.state?.__mmSerial;
    // A state copied from the entry under it brings that entry's marks along.
    const { __mmOverlay, __mmBelow, ...rest } = state;
    push(own ? state : { ...rest, __mmSerial: newSerial() }, unused, url);
    sync();
  };
  sync();
  window.addEventListener("popstate", onPop, true);
}

// When the module loads, not in an effect: Chrome runs the popstate listeners
// of window in the order they were added, capture or not, and ours has to come
// before Next's and the page's (a list that re-reads its filters from the
// address). Header.jsx imports this file, so it loads with every page.
if (typeof window !== "undefined") install();

/**
 * @param {boolean} open
 * @param {() => void} onClose
 */
export default function useBackCloses(open, onClose) {
  const closeRef = useRef(onClose);
  useLayoutEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  // Back asked the overlay to close and it may stay open (a dialog that goes
  // back one step inside itself): the effect runs again and, if it is still
  // open, gives it a new entry for the next Back.
  const [asked, ask] = useReducer((/** @type {number} */ n) => n + 1, 0);

  useEffect(() => {
    if (!open) return undefined;
    const id = newSerial();
    const here = marks(window.history.state);
    let serial;
    if (here.id !== undefined && here.serial !== undefined && !isLive(here.id)) {
      // Standing on the entry of an overlay closed a moment ago (or React's
      // dev re-run of this effect): take it over instead of adding another.
      serial = here.serial;
      window.history.replaceState({ ...entryState(), __mmOverlay: id }, "", window.location.href);
    } else {
      // Next writes a state that carries its own __NA as is, with no router
      // restore (app-router.js pushState patch).
      const below = here.serial ?? newSerial();
      if (here.serial === undefined) {
        window.history.replaceState({ ...entryState(), __mmSerial: below }, "", window.location.href);
      }
      serial = newSerial();
      window.history.pushState({ ...entryState(), __mmOverlay: id, __mmSerial: serial, __mmBelow: below }, "", window.location.href);
    }
    stack.push({
      id,
      serial,
      close: () => {
        closeRef.current();
        ask();
      },
    });
    return () => {
      // Closed by Back: already off the stack. Otherwise its entry is now
      // dead, and the next Back steps over it (see the header).
      const at = stack.findIndex((o) => o.id === id);
      if (at !== -1) stack.splice(at, 1);
    };
  }, [open, asked]);
}

/** Test-only: forget every overlay. */
export function resetBackClosesForTests() {
  stack.length = 0;
}

/**
 * For a panel that covers the page only on a narrow screen and sits beside it,
 * or hangs from its button, on a wide one: there Back stays the page's (MEH-4467).
 *
 * @param {number} px the width, in pixels, from which it no longer covers the page
 * @param {boolean} open
 * @param {(() => void) | undefined} onClose
 */
export function useBackClosesBelow(px, open, onClose) {
  const narrow = useMediaQuery(narrowerThan(px)) === true;
  useBackCloses(open && narrow, () => onClose?.());
}
