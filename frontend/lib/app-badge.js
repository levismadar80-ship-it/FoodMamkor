// @ts-check
/**
 * Module:   app-badge
 * Purpose:  The number on the icon of the installed app (home screen, dock):
 *           how many of the business's orders wait for an answer. Written only
 *           on a device that gets the order push, which is what keeps it true
 *           while the site is closed; taking it off always works.
 * Touches:  the browser's Badging API (navigator.setAppBadge / clearAppBadge)
 *           and localStorage "mehamakor.orderPushOff". iPhone and iPad: only
 *           the site added to the home screen, with notifications allowed
 *           (webkit.org/blog/14112). A browser without it shows nothing.
 * Does NOT: count (lib/use-orders-tab.js passes the server's count), or run
 *           with the site closed: there public/sw.js does the same from the
 *           order push's `app_badge`.
 * Related:  lib/browser-storage.js takes the number off on sign-out and on
 *           account deletion, from any page.
 * History:  MEH-4650 (creation, 25/12/2026)
 */

const PUSH_OFF_KEY = "mehamakor.orderPushOff";

/** She turned the order notification off (or on) on this device. The browser
 * keeps its subscription either way (OrdersPushRow), so it cannot tell.
 * @param {boolean} off */
export function setPushOffHere(off) {
  try {
    if (off) globalThis.localStorage.setItem(PUSH_OFF_KEY, "1");
    else globalThis.localStorage.removeItem(PUSH_OFF_KEY);
  } catch {
    // Storage blocked: the number may come back while the dashboard is open.
  }
  if (off) showWaitingOnIcon(0);
}

function pushReachesHere() {
  if (/** @type {any} */ (globalThis).Notification?.permission !== "granted") return false;
  try {
    // eslint-disable-next-line no-restricted-syntax -- picks a code path; it is never painted
    return globalThis.localStorage.getItem(PUSH_OFF_KEY) !== "1";
  } catch {
    // cannot read her switch: keep the default, the badge stays on
    return true;
  }
}

/** Never throws: the number is an extra, the dashboard itself shows the count.
 * @param {number} count 0 takes the number off */
export function showWaitingOnIcon(count) {
  const nav = /** @type {any} */ (globalThis.navigator);
  if (count > 0 && !pushReachesHere()) return;
  try {
    const done = count > 0 ? nav?.setAppBadge?.(count) : nav?.clearAppBadge?.();
    done?.catch?.(() => {});
  } catch {
    // This browser refused it.
  }
}
