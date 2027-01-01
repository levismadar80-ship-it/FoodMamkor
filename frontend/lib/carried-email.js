// @ts-check
/**
 * Module:   carried-email
 * Purpose:  The address typed on the sign-in page goes along to «שכחתי סיסמה»,
 *           so she does not type it twice (WCAG 2.2, 3.3.7).
 * Does NOT: put it in the URL (it would reach logs and analytics) or in browser
 *           storage: it lives in memory, is read once, and a reload forgets it.
 * Related:  app/[locale]/login/LoginClient.jsx (leaves it),
 *           app/[locale]/forgot-password/ForgotPasswordClient.jsx (takes it)
 * History:  MEH-4467 (creation)
 */

import { useEffect, useState, useSyncExternalStore } from "react";

/** A new object for every trip, so the same address typed twice fills twice.
 *  @type {{ email: string } | null} */
let carried = null;
/** @type {Set<() => void>} */
const listeners = new Set();

/** @param {{ email: string } | null} next */
function leave(next) {
  carried = next;
  listeners.forEach((tell) => tell());
}
const subscribeCarried = (/** @type {() => void} */ tell) => {
  listeners.add(tell);
  return () => listeners.delete(tell);
};

/** @param {string} email */
export function carryEmail(email) {
  leave(email.trim() ? { email: email.trim() } : null);
}

/**
 * Calls `fill` once with the address the last page left. Also when the page was
 * kept alive and she comes back to it with another address.
 * @param {(email: string) => void} fill
 */
export function useCarriedEmail(fill) {
  const left = useSyncExternalStore(subscribeCarried, () => carried, () => null);
  const [filled, setFilled] = useState(/** @type {{ email: string } | null} */ (null));
  if (left && left !== filled) {
    setFilled(left);
    fill(left.email);
  }
  useEffect(() => {
    if (left) leave(null); // read once
  }, [left]);
}
