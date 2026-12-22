// @ts-check
"use client";
/**
 * Module:   use-back-closes
 * Purpose:  The phone's own Back (Android's button, the iPhone's edge swipe,
 *           the browser's ←) closes an open sheet or dialog instead of
 *           leaving the page under it (Sapir 22/12). While an overlay is open
 *           it owns one history entry on the same address; Back pops it and
 *           the overlay closes.
 * Touches:  window.history (one entry per open overlay, same URL; marks in
 *           history.state: __mmOverlay, __mmSerial).
 * Does NOT: change the address, focus or scroll; the overlay keeps its own
 *           Escape and focus handling (hooks/useDialogFocus.js). Steps of one
 *           screen are `lib/use-history-step.js`.
 * Related:  components/ui/Dialog.jsx and the sheets that call it;
 *           __tests__/UseBackCloses.test.jsx.
 * History:  MEH-2857 follow-up (22/12/2026, Sapir: «החזרה הרגילה לא עובדת»).
 *
 * DO NOT call history.back() when an overlay is closed by its ×, scrim or a
 * choice: a link or router.push in the same click is still loading, and the
 * popstate of that back() makes Next drop it (app-router-instance.js: a
 * restore marks the pending navigation `discarded`). Instead the entry stays
 * and is "dead" (no open overlay owns it); a Back that stands on or lands on
 * a dead entry steps over it, so the visitor never presses Back for nothing.
 *
 * React Aria, Radix and Headless UI leave history alone; Android's
 * CloseWatcher closes on Back only in Chromium, and the iPhone, where Sapir
 * tests, has neither, hence the history entry.
 */
import { useEffect, useLayoutEffect, useRef } from "react";

/** @typedef {{ id: number, serial: number, close: () => void }} Open */
/** @type {Open[]} */
const stack = [];
let nextId = 1;
// Serials grow with time across reloads, so an older entry always has a
// smaller one and the direction of a pop can be read from two of them.
let lastSerial = 0;
const newSerial = () => {
  lastSerial = Math.max(lastSerial + 1, Date.now() * 1000);
  return lastSerial;
};
/** @type {{ id?: number, serial?: number }} the entry on screen, as we last saw it */
let cur = {};
// history.back()/forward() calls of ours whose popstate has not come yet.
let skipping = 0;
let listening = false;

const marks = (state) => ({ id: state?.__mmOverlay, serial: state?.__mmSerial });
const isLive = (id) => id !== undefined && stack.some((o) => o.id === id);
const isDead = (id) => id !== undefined && !isLive(id);

/** Close every open overlay whose entry is above `serial` (all when unknown). */
function closeAbove(serial) {
  let closed = false;
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    if (serial === undefined || stack[i].serial > serial) {
      const [o] = stack.splice(i, 1);
      o.close();
      closed = true;
    }
  }
  return closed;
}

function closeOwner(id) {
  const at = stack.findIndex((o) => o.id === id);
  if (at === -1) return;
  const [o] = stack.splice(at, 1);
  o.close();
}

function step(dir) {
  skipping += 1;
  if (dir === "back") window.history.back();
  else window.history.forward();
}

function onPop() {
  const prev = cur;
  const arr = marks(window.history.state);
  cur = arr;
  const forward =
    prev.serial !== undefined && arr.serial !== undefined && arr.serial > prev.serial;
  // The pop of our own step over a dead entry. Landing on another dead one
  // needs nothing: the next Back steps over it (prev is dead, below).
  if (skipping > 0) {
    skipping -= 1;
    return;
  }
  if (forward) {
    if (isDead(arr.id)) step("forward");
    return;
  }
  const closed = closeAbove(arr.serial);
  if (closed) {
    if (isDead(arr.id)) step("back");
    return;
  }
  // The visitor stood on an entry whose overlay was already closed: this
  // press is meant for what is under it.
  if (isLive(arr.id)) closeOwner(arr.id);
  else if (isDead(prev.id) || isDead(arr.id)) step("back");
}

function listen() {
  if (listening) return;
  listening = true;
  // Capture, so the overlay closes before the page's own listeners read
  // the popstate (FilterSheet, kept-alive pages).
  window.addEventListener("popstate", onPop, true);
}

/**
 * @param {boolean} open
 * @param {() => void} onClose
 */
export default function useBackCloses(open, onClose) {
  const closeRef = useRef(onClose);
  useLayoutEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open || typeof window === "undefined") return undefined;
    listen();
    const id = nextId;
    nextId += 1;
    const state = window.history.state;
    const here = marks(state);
    let serial;
    if (isDead(here.id) && here.serial !== undefined) {
      // Standing on the entry of an overlay closed a moment ago (or React's
      // dev re-run of this effect): take it over instead of adding another.
      serial = here.serial;
      window.history.replaceState({ ...state, __mmOverlay: id }, "", window.location.href);
    } else {
      // Next copies its own state through; a state that carries __NA is
      // written as is, with no router restore (app-router.js pushState patch).
      if (here.serial === undefined) {
        window.history.replaceState({ ...state, __mmSerial: newSerial() }, "", window.location.href);
      }
      serial = newSerial();
      window.history.pushState({ ...window.history.state, __mmOverlay: id, __mmSerial: serial }, "", window.location.href);
    }
    cur = { id, serial };
    stack.push({ id, serial, close: () => closeRef.current() });
    return () => {
      // Closed by Back: already off the stack. Otherwise its entry is now
      // dead, and the next Back steps over it (see the header).
      const at = stack.findIndex((o) => o.id === id);
      if (at !== -1) stack.splice(at, 1);
    };
  }, [open]);
}

/** Test-only: forget every overlay. */
export function resetBackClosesForTests() {
  stack.length = 0;
  skipping = 0;
  cur = {};
}
