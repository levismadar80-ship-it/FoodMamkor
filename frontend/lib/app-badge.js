// @ts-check
/**
 * Module:   app-badge
 * Purpose:  The number on the icon of the installed app (home screen, dock):
 *           how many of the business's orders wait for an answer.
 * Touches:  the browser's Badging API (navigator.setAppBadge / clearAppBadge).
 *           iPhone and iPad: only the site added to the home screen, with
 *           notifications allowed (webkit.org/blog/14112). A browser without
 *           it, or a plain tab, shows nothing.
 * Does NOT: count (lib/use-orders-tab.js passes the server's count), or run
 *           with the site closed: there public/sw.js does the same from the
 *           order push's `app_badge`.
 * History:  MEH-4650 (creation, 25/12/2026)
 */

import { onSignOut } from "@/lib/sign-out-cleanup";

/** Never throws: the number is an extra, the dashboard itself shows the count.
 * @param {number} count 0 takes the number off */
export function showWaitingOnIcon(count) {
  const nav = /** @type {any} */ (globalThis.navigator);
  try {
    const done = count > 0 ? nav?.setAppBadge?.(count) : nav?.clearAppBadge?.();
    done?.catch?.(() => {});
  } catch {
    // This browser refused it.
  }
}

// The number is one business's; whoever signs in next must not see it.
onSignOut(() => showWaitingOnIcon(0));
