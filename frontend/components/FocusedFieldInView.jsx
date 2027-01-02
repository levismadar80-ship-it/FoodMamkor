// @ts-check
"use client";

/**
 * Module:   FocusedFieldInView
 * Purpose:  What gets the focus is on screen: in Safari a text field is not
 *           left under the sticky header or cut by the foot of the screen,
 *           and in every browser a tab, chip or
 *           card the keyboard reaches in a row that scrolls sideways is not
 *           left cut off at the row's edge.
 * Why:      globals.css gives every control a `scroll-margin-top` for this, and
 *           Chrome follows it. For a text field Safari scrolls to the text
 *           cursor instead and ignores the margin, so Shift+Tab, or a form that
 *           moves to its first empty field, stopped 12 px above the top of the
 *           screen (measured in WebKit on /recommend, 25/12), and Tab left a
 *           text box with only its first lines in view (/admin/producers/new, 30/12).
 *           Chrome too follows the cursor in a text box of several lines: Tab
 *           to a recipe's steps on a phone left the rest under the bottom bar
 *           (measured in Chromium, 29/12).
 *           For a control that is partly in view the browser does not scroll
 *           a sideways row at all: on /admin at 390px a tab got the focus with
 *           6 of its 117px showing (measured in Chromium, 25/12).
 *           Safari does not hold the page still when something above grows
 *           (no scroll anchoring): on the home page a row that arrived late
 *           pushed the footer link in focus 216 px below the screen (spec 88,
 *           31/12). A control the keyboard reached is brought back then.
 * Does NOT: move a row for a mouse or finger press (the click would be lost), or
 *           a field that is already whole on screen, one inside a
 *           dialog or in a bar that sticks to the top, or any other control
 *           the visitor scrolled away from.
 *           DO NOT use `scroll-padding-top` on <html> instead: it adds to
 *           every `scroll-mt-*` the sections carry.
 * Related:  app/globals.css (WCAG 2.4.11 block) ·
 *           e2e/flows/88-focus-not-covered.spec.ts.
 * History:  MEH-4467 (creation, the nightly iPhone run of 25/12; 27/12 a
 *           non-element target is ignored, Sentry JAVASCRIPT-NEXTJS-31).
 */
import { useEffect } from "react";
import { isTextEntry } from "@/lib/text-entry";

/** The nearest box around `el` that scrolls sideways now. @param {HTMLElement} el */
function sidewaysRow(el) {
  for (let box = el.parentElement; box && box !== document.body; box = box.parentElement) {
    if (box.scrollWidth > box.clientWidth && /auto|scroll/.test(getComputedStyle(box).overflowX)) return box;
  }
  return null;
}

/** @param {HTMLElement} el */
function showWholeInRow(el) {
  if (!el.matches(":focus-visible")) return;
  const row = sidewaysRow(el);
  if (!row) return;
  requestAnimationFrame(() => {
    if (document.activeElement !== el) return;
    const style = getComputedStyle(row);
    const edge = row.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    // `scroll-padding` is where the row says its arrows and fade sit.
    const left = edge.left + (Number.parseFloat(style.scrollPaddingLeft) || 0);
    const right = edge.right - (Number.parseFloat(style.scrollPaddingRight) || 0);
    // "start", not "nearest": a row with scroll-snap pulls "nearest" back.
    if (box.left < left || box.right > right) el.scrollIntoView({ inline: "start", block: "nearest", behavior: "instant" });
  });
}

/** What a finger or a mouse button is holding down now: moving a field then would select its text. @type {EventTarget | null} */
let held = null;
/** @param {PointerEvent} event */
const onPress = (event) => { held = event.target; };
const onLetGo = () => { held = null; };

/** The control the keyboard reached, while the visitor has it on screen. @type {HTMLElement | null} */
let kept = null;

/** Follows the page's height, and only while a control is kept: a watcher on the
 *  whole page makes Safari report "ResizeObserver loop" each time another part of
 *  the page is measured in the same frame. @type {ResizeObserver | null} */
let size = null;

/** How long after the focus moved or the page changed its height a scroll event
 *  is still an answer to that, and not the visitor's own: half a second, and ten
 *  drawn frames. A busy phone can spend the half second without drawing once,
 *  and Safari's own scroll then came after it (spec 88, 2/1/2027). */
const SETTLE_MS = 500;
const SETTLE_FRAMES = 10;
let settledAt = 0;
let framesLeft = 0;
/** One count runs at a time. */
let counting = false;
function countFrame() {
  framesLeft -= 1;
  counting = framesLeft > 0;
  if (counting) requestAnimationFrame(countFrame);
}
function startSettling() {
  settledAt = performance.now() + SETTLE_MS;
  framesLeft = SETTLE_FRAMES;
  if (counting) return;
  counting = true;
  requestAnimationFrame(countFrame);
}
const settling = () => framesLeft > 0 || performance.now() < settledAt;

/** The page's height when it was last answered. */
let height = 0;

/** @param {HTMLElement | null} el */
function setKept(el) {
  if (el) {
    height = document.body.offsetHeight;
    startSettling();
  } else framesLeft = 0;
  if (el === kept) return;
  if (el) size?.observe(document.body);
  else size?.disconnect();
  kept = el;
}

/** Is all of `el` between the header and the bottom bar? @param {HTMLElement} el */
function betweenTheBars(el) {
  const page = getComputedStyle(document.documentElement);
  const { top, bottom } = el.getBoundingClientRect();
  return top >= (Number.parseFloat(page.getPropertyValue("--chrome-top")) || 0)
    && bottom <= window.innerHeight - (Number.parseFloat(page.scrollPaddingBottom) || 0);
}

/** @param {HTMLElement} el */
function returnToView(el) {
  if (!betweenTheBars(el)) el.scrollIntoView({ block: "nearest", behavior: "instant" });
}

/** A scroll that takes the control away. Safari sends one of its own around a
 *  growth, in that frame or a few later, and it must not pass for the visitor's:
 *  spec 88 lost the footer link that way three times (31/12, 1/1/2027). Later than
 *  that it is a scroll with no wheel or finger (a screen reader, the scroll bar).
 *  Its event can come before `onPageResize` is told of the growth: the height says so. */
function onPageScroll() {
  if (!kept || betweenTheBars(kept)) return;
  if (document.body.offsetHeight !== height) return onPageResize();
  if (settling()) returnToView(kept);
  else setKept(null);
}

/** The page grew or shrank. */
function onPageResize() {
  if (!kept) return;
  height = document.body.offsetHeight;
  startSettling();
  // A control taken off the page loses the focus without an event.
  if (document.activeElement !== kept) setKept(null);
  else returnToView(kept);
}

/** The visitor went on by wheel, finger, mouse or another key: the page is theirs. @param {Event} event */
function letGoOnInput(event) {
  if (event instanceof KeyboardEvent && /^(Tab|Shift|Control|Alt|Meta)$/.test(event.key)) return;
  setKept(null);
}

/** The focus left it, also when it went nowhere: stop following the page. */
function letGoOnBlur() {
  setKept(null);
}

/** @param {HTMLElement} el */
const keep = (el) => {
  setKept(el.matches(":focus-visible") && !isTextEntry(el) && !el.closest('[role="dialog"], [data-top-bar]') ? el : null);
};

/** @param {FocusEvent} event */
function onFocusIn(event) {
  // MEH-4467: `focusin` can be dispatched on the document itself, which has no
  // `matches` or `closest` (Sentry JAVASCRIPT-NEXTJS-31).
  if (!(event.target instanceof Element)) return;
  const field = /** @type {HTMLElement} */ (event.target);
  showWholeInRow(field);
  keep(field);
  if (!isTextEntry(field) || field.closest('[role="dialog"], [data-top-bar]')) return;
  const pressed = held === field;
  // The browser's own scroll comes after this event.
  requestAnimationFrame(() => {
    if (document.activeElement !== field) return;
    const page = getComputedStyle(document.documentElement);
    const header = Number.parseFloat(page.getPropertyValue("--chrome-top")) || 0;
    // globals.css keeps the room of the bottom bar as the page's scroll padding.
    const foot = window.innerHeight - (Number.parseFloat(page.scrollPaddingBottom) || 0);
    const { top, bottom, left, width } = field.getBoundingClientRect();
    // A bar under the header (dashboard tabs, section links) covers the first
    // lines of a tall text box the same way: there the browser follows the text
    // cursor, which can already be in view below the bar.
    const underABar = () => document.elementFromPoint(left + width / 2, top + 2)?.closest("[data-top-bar]");
    if (top < header || underABar() || (bottom > foot && !pressed)) field.scrollIntoView({ block: "nearest", behavior: "instant" });
  });
}

export default function FocusedFieldInView() {
  useEffect(() => {
    /** @type {Array<[string, any]>} */
    const heard = [["focusin", onFocusIn], ["pointerdown", onPress], ["pointerup", onLetGo], ["pointercancel", onLetGo], ["scroll", onPageScroll], ["focusout", letGoOnBlur],
      ["wheel", letGoOnInput], ["touchmove", letGoOnInput], ["pointerdown", letGoOnInput], ["keydown", letGoOnInput]];
    for (const [name, answer] of heard) document.addEventListener(name, answer, { capture: true, passive: true });
    size = new ResizeObserver(onPageResize);
    // The keyboard can reach a control before this script runs on a slow phone.
    if (document.activeElement instanceof HTMLElement) keep(document.activeElement);
    return () => {
      setKept(null);
      size = null;
      for (const [name, answer] of heard) document.removeEventListener(name, answer, true);
    };
  }, []);
  return null;
}
