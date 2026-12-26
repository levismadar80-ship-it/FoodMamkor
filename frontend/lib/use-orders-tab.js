// @ts-check
/**
 * Module:   use-orders-tab
 * Purpose:  Whether the dashboard shows the «הזמנות» tab, and its counter
 *           (orders waiting for an answer).
 * Touches:  GET /producers/me/order-settings (404 = ordering off on this
 *           server → no tab) · GET /producers/me/product-orders?status=pending
 *           · the number on the installed app's icon (lib/app-badge.js), written
 *           on every read: a push may have moved it since the last one.
 * Does NOT: read a build flag — the server's 404 is the one switch
 *           (lib/product-orders.js says why).
 * History:  MEH-3316 (creation; stage 4 of MEH-3216) · MEH-3526 (staff: no
 *           settings read — that route is the owner's; the tab is always there)
 *           · MEH-4650 (the icon's number; read again when the app comes back
 *           into view, since an order may have been answered elsewhere)
 *           · MEH-4467 (a failed count no longer hides the tab)
 */

import { useEffect, useState } from "react";
import { showWaitingOnIcon } from "@/lib/app-badge";
import { ORDERS_CHANGED_EVENT, loadSettings, pendingCount } from "@/lib/product-orders";

const FORBIDDEN = 403;

/**
 * @param {{ enabled: boolean, refreshKey: string, staff?: boolean }} options `enabled` false
 *   (an organizer, or no business yet) skips both requests. `staff` (MEH-3526):
 *   order staff, whose only screen IS the tab, read the counter alone.
 * @returns {{ visible: boolean, pending: number }}
 */
export function useOrdersTab({ enabled, refreshKey, staff = false }) {
  const [state, setState] = useState({ visible: false, pending: 0 });
  const [changes, setChanges] = useState(0);
  useEffect(() => {
    const bump = () => setChanges((n) => n + 1);
    const onVisible = () => {
      if (document.visibilityState === "visible") bump();
    };
    window.addEventListener(ORDERS_CHANGED_EVENT, bump);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener(ORDERS_CHANGED_EVENT, bump);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    (async () => {
      const settings = staff ? true : await loadSettings();
      // Orders are on, so the tab is there even when the count below fails.
      if (live && settings !== null) setState((s) => (s.visible ? s : { ...s, visible: true }));
      const pending = settings ? await pendingCount() : 0;
      if (!live) return;
      setState({ visible: settings !== null, pending });
      showWaitingOnIcon(pending);
    })().catch((error) => {
      // Not hers to see any more (removed from the staff, blocked): no push
      // will correct the number. Any other failure leaves it as it was.
      if (live && error?.response?.status === FORBIDDEN) showWaitingOnIcon(0);
    });
    return () => {
      live = false;
    };
  }, [enabled, refreshKey, changes, staff]);
  return state;
}
