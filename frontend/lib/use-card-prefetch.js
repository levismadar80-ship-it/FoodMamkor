// @ts-check
"use client";

/**
 * Module:   use-card-prefetch
 * Purpose:  Fetch a business page before its card is tapped, so the tap opens
 *           a page the browser already holds.
 *           Mouse: a pointer that rests on the card (HOVER_MS).
 *           Touch: a finger gives no such notice, so when the list comes to
 *           rest after the visitor scrolled it, the cards nearest the middle
 *           of the screen are fetched (PER_REST, up to PER_PAGE a page).
 * Touches:  router.prefetch only.
 * Does NOT: fetch anything on load, or before the visitor scrolls: that
 *           weight was taken off these pages on purpose (MEH-4088). Nor on
 *           data saver or a slow connection. A swipe that starts on a card
 *           still fetches only the light part, as before.
 * Related:  components/ProducerCard.jsx (the one user) ·
 *           lib/use-intent-prefetch.js (menus and tabs, light part only) ·
 *           e2e/flows/84-card-opens-ready-page.spec.ts.
 *
 * `kind: "full"` is the whole page, about 65 KB; without it Next fetches the
 * part all business pages share, and the tap still waits for the server.
 */
import { useEffect, useRef } from "react";

export const HOVER_MS = 65;
export const REST_MS = 200;
const PER_REST = 2;
const PER_PAGE = 6;

/** Cards on the page, with the call that fetches each one's page. @type {Map<Element, () => void>} */
const cards = new Map();
let timer = /** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined);
let budget = { path: "", asked: /** @type {Set<Element>} */ (new Set()) };

function savesData() {
  const c = /** @type {any} */ (navigator).connection;
  return Boolean(c?.saveData || /(^|-)2g$|^3g$/.test(c?.effectiveType ?? ""));
}

/** @param {DOMRect} box  A list kept hidden behind another page has no box. */
function onScreen(box) {
  return box.width > 0 && box.bottom > 0 && box.top < window.innerHeight && box.right > 0 && box.left < window.innerWidth;
}

function nearestToMiddle() {
  const middle = window.innerHeight / 2;
  return [...cards.keys()]
    .map((el) => ({ el, box: el.getBoundingClientRect() }))
    .filter(({ box }) => onScreen(box))
    .map(({ el, box }) => ({ el, away: Math.abs((box.top + box.bottom) / 2 - middle) }))
    .sort((one, two) => one.away - two.away)
    .slice(0, PER_REST)
    .map(({ el }) => el);
}

function warmNearest() {
  if (savesData()) return;
  if (budget.path !== window.location.pathname) budget = { path: window.location.pathname, asked: new Set() };
  for (const el of nearestToMiddle()) {
    if (budget.asked.has(el)) continue;
    if (budget.asked.size >= PER_PAGE) return;
    budget.asked.add(el);
    cards.get(el)?.();
  }
}

function onScroll() {
  clearTimeout(timer);
  timer = setTimeout(warmNearest, REST_MS);
}

/** @param {Element} el @param {() => void} fetchPage */
function watch(el, fetchPage) {
  // capture: a sideways row of cards scrolls itself, and that never bubbles.
  if (cards.size === 0) document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  cards.set(el, fetchPage);
  return () => {
    cards.delete(el);
    if (cards.size > 0) return;
    document.removeEventListener("scroll", onScroll, { capture: true });
    clearTimeout(timer);
  };
}

/**
 * @param {{ prefetch: (href: string, options?: any) => void }} router
 * @param {string} href
 * @param {boolean} opensPage  false for a card whose tap selects it instead
 */
export function useCardPrefetch(router, href, opensPage) {
  const cardRef = useRef(/** @type {HTMLElement | null} */ (null));
  const hover = useRef(/** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined));

  useEffect(() => {
    const el = cardRef.current;
    if (!el || !opensPage || !window.matchMedia?.("(hover: none)")?.matches) return undefined;
    return watch(el, () => router.prefetch(href, { kind: "full" }));
  }, [router, href, opensPage]);
  useEffect(() => () => clearTimeout(hover.current), []);

  const light = () => router.prefetch(href);
  return {
    cardRef,
    intent: {
      onTouchStart: light,
      onFocus: light,
      /** @param {import("react").PointerEvent} e */
      onPointerEnter: (e) => {
        light();
        if (e.pointerType !== "mouse" || savesData()) return;
        clearTimeout(hover.current);
        hover.current = setTimeout(() => router.prefetch(href, { kind: "full" }), HOVER_MS);
      },
      onPointerLeave: () => clearTimeout(hover.current),
    },
  };
}
