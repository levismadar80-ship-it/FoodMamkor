// @ts-check
"use client";

/**
 * Module:   use-card-prefetch
 * Purpose:  Fetch part of a business page before its card is tapped (AHEAD).
 *           Mouse: a pointer that rests on the card (HOVER_MS).
 *           Touch: a finger gives no such notice, so when the list comes to
 *           rest after the visitor scrolled it, the cards nearest the middle
 *           of the screen are fetched (PER_REST, up to PER_PAGE each time a list is opened).
 * Touches:  router.prefetch only.
 * Does NOT: fetch anything on load, or after a scroll no finger made (Back
 *           puts the list in its place, a link jumps): that weight was taken
 *           off these pages on purpose (MEH-4088). Nor on data saver or a slow
 *           connection where the browser says so; Safari never does
 *           (no navigator.connection), so an iPhone always fetches. A swipe
 *           that starts on a card still fetches only the light part, as before.
 * Related:  components/ProducerCard.jsx (the one user) ·
 *           lib/use-intent-prefetch.js (menus and tabs, light part only) ·
 *           e2e/flows/84-card-opens-ready-page.spec.ts.
 *
 * AHEAD is the light part, which all business pages share; the tap waits for
 * the server for the rest. `{ kind: "full" }` fetches the whole page, about
 * 65 KB, and the tap opens it at once. It was on for two days and is off since
 * 25/12 (MEH-4467): Next 16.5.3 streams a full fetch into its cache, and when
 * the network drops mid-way it keeps the half it got. A tap on that card then
 * did nothing until a reload, with the network back. Every kind but "auto" and
 * "shell" takes that path while `partialPrefetching` is off. Reading the answer
 * to its end before Next sees it left a blank page when the tap came during the
 * fetch. Turn it on again only with e2e/flows/84-card-opens-ready-page green.
 */
import { useEffect, useRef } from "react";

const AHEAD = { kind: "auto" };
export const HOVER_MS = 65;
export const REST_MS = 200;
const PER_REST = 2;
const PER_PAGE = 6;

/** Cards on the page, and the page each one opens. @type {Map<Element, { href: string, fetchPage: () => void }>} */
const cards = new Map();
let timer = /** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined);
let budget = { path: "", asked: /** @type {Set<string>} */ (new Set()) };
let finger = false;

function savesData() {
  const c = /** @type {any} */ (navigator).connection;
  return Boolean(c?.saveData || /(^|-)2g$|^3g$/.test(c?.effectiveType ?? ""));
}

/** @param {DOMRect} box  A list kept hidden behind another page has no box. */
function onScreen(box) {
  return box.width > 0 && box.bottom > 0 && box.top < window.innerHeight && box.right > 0 && box.left < window.innerWidth;
}

/** @param {Node} scroller  A sheet over the list, or a row of chips, holds none of the cards. */
function nearestToMiddle(scroller) {
  const middle = window.innerHeight / 2;
  return [...cards.entries()]
    .filter(([el]) => scroller.contains(el))
    .map(([el, card]) => ({ card, box: el.getBoundingClientRect() }))
    .filter(({ box }) => onScreen(box))
    .map(({ card, box }) => ({ card, away: Math.abs((box.top + box.bottom) / 2 - middle) }))
    .sort((one, two) => one.away - two.away)
    .slice(0, PER_REST)
    .map(({ card }) => card);
}

/** @param {Node} scroller */
function warmNearest(scroller) {
  finger = false;
  if (savesData()) return;
  if (budget.path !== window.location.pathname) budget = { path: window.location.pathname, asked: new Set() };
  for (const { href, fetchPage } of nearestToMiddle(scroller)) {
    if (budget.asked.has(href)) continue;
    if (budget.asked.size >= PER_PAGE) return;
    budget.asked.add(href);
    fetchPage();
  }
}

function onTouchMove() {
  finger = true;
}

/** @param {Event} e */
function onScroll(e) {
  if (!finger) return;
  const scroller = /** @type {Node} */ (e.target);
  clearTimeout(timer);
  timer = setTimeout(() => warmNearest(scroller), REST_MS);
}

// capture: a sideways row of cards scrolls itself, and that never bubbles.
const LISTEN = { capture: true, passive: true };

/** @param {Element} el @param {string} href @param {() => void} fetchPage */
function watch(el, href, fetchPage) {
  if (cards.size === 0) {
    document.addEventListener("touchmove", onTouchMove, LISTEN);
    document.addEventListener("scroll", onScroll, LISTEN);
  }
  cards.set(el, { href, fetchPage });
  return () => {
    cards.delete(el);
    if (cards.size > 0) return;
    document.removeEventListener("touchmove", onTouchMove, LISTEN);
    document.removeEventListener("scroll", onScroll, LISTEN);
    clearTimeout(timer);
    finger = false;
  };
}

/**
 * @param {{ prefetch: (href: string, options?: any) => void }} router
 * @param {string} href
 * @returns `card` goes on the card's root (a click anywhere on it opens the
 *   page, so the mouse is read there), `intent` on its links.
 */
export function useCardPrefetch(router, href) {
  const ref = useRef(/** @type {HTMLElement | null} */ (null));
  const hover = useRef(/** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined));

  useEffect(() => {
    const el = ref.current;
    if (!el || !window.matchMedia?.("(hover: none)")?.matches) return undefined;
    return watch(el, href, () => router.prefetch(href, AHEAD));
  }, [router, href]);
  useEffect(() => () => clearTimeout(hover.current), []);

  const light = () => router.prefetch(href);
  return {
    card: {
      ref,
      /** @param {import("react").PointerEvent} e */
      onPointerEnter: (e) => {
        light();
        if (e.pointerType !== "mouse" || savesData()) return;
        clearTimeout(hover.current);
        hover.current = setTimeout(() => router.prefetch(href, AHEAD), HOVER_MS);
      },
      onPointerLeave: () => clearTimeout(hover.current),
    },
    intent: { onTouchStart: light, onFocus: light },
  };
}
