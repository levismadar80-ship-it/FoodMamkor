// @ts-check
/**
 * Module:   sign-out-cleanup
 * Purpose:  What a module keeps in memory about the person using the site
 *           (an order's name, phone and address; an owner's unsent lines)
 *           goes when she signs out. The module registers its own «forget»
 *           here, so lib/auth-context.js does not have to load it.
 * Does NOT: cover page state (components/ForgetOnSignOut.jsx) or a session
 *           that merely expires: the same person is still there.
 * Related:  lib/auth-context.js `logout` (runs it).
 */
import { captureException } from "./sentry-capture";

/** @type {Set<() => void>} */
const cleanups = new Set();

/** @param {() => void} forget called on every deliberate sign-out */
export function onSignOut(forget) {
  cleanups.add(forget);
}

export function runSignOutCleanups() {
  for (const forget of cleanups) {
    try {
      forget();
    } catch (error) {
      // The rest must still be forgotten, and the sign-out must still finish.
      captureException(error);
    }
  }
}
