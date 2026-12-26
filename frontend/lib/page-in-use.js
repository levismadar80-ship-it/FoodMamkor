// @ts-check
/**
 * Module:   page-in-use
 * Purpose:  Did the person type, choose or attach something on this page since
 *           she opened the site? When her session ends, such a page stays as it
 *           is behind «sign in again»; a page she only read goes on as before.
 * Touches:  this tab's memory only, and only the page's address: never what
 *           was typed.
 * Does NOT: know whether the text was already saved. A page that was used and
 *           then saved also counts, which costs one sign-in window and no text.
 * Related:  lib/auth-context.js (`auth:expired`), components/auth/SignInAgain.jsx
 */

/** A choice made with a button (a chip, a switch, a day in a calendar). */
const CHOICE = 'form button, [role="dialog"] button, [role="switch"], [role="checkbox"], [role="radio"], [aria-pressed]';
const PAGE = 'main, footer, [role="dialog"]';

/** Addresses, because a page left behind stays alive with its text (React Activity). @type {Set<string>} */
const used = new Set();

/** @param {Event} event */
function mark(event) {
  const el = event.target;
  if (!(el instanceof Element) || !el.closest(PAGE)) return;
  if (event.type === "click" && !el.closest(CHOICE)) return;
  used.add(globalThis.location.pathname);
}

const EVENTS = ["input", "change", "drop", "click"];

/** @returns {() => void} stop watching */
export function watchPageUse() {
  for (const name of EVENTS) document.addEventListener(name, mark, true);
  return () => {
    for (const name of EVENTS) document.removeEventListener(name, mark, true);
  };
}

export const pageInUse = () => used.has(globalThis.location.pathname);

/** The page waits behind «sign in again»: it sends nothing until its own person
 * is back (lib/api.js), whoever has signed in by then. */
let paused = false;
/** @param {boolean} on */
export const pausePage = (on) => { paused = on; };
export const pagePaused = () => paused;

/** On sign-out: every page is thrown away then. */
export const forgetPageUse = () => used.clear();
