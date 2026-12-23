// @ts-check
/**
 * Module:   use-reset-after-send
 * Purpose:  Put a form back to empty once the page it sent from is left. A
 *           page is kept alive on the way out (cacheComponents, React
 *           Activity) and shown again as it was: after an order was sent, the
 *           owner who opened «הוספת הזמנה» again found the last order's sheet
 *           open, its cart full and its button still spinning (MEH-4518).
 * Does NOT: clear anything while the page is on screen (the thank-you stays;
 *           a send that navigates away would flash an empty sheet), and does
 *           nothing when no send succeeded.
 * Related:  components/public/OrderSheet.jsx, and the forms that show a «sent»
 *           message in their place (/contact, /recommend, the password pages),
 *           .claude/rules/frontend.md «A page is kept alive on Back».
 * History:  MEH-4518 (creation). 23/12: the public forms
 *           (SentFormResetsOnReturn.test.jsx).
 */

import { useEffect, useEffectEvent, useRef } from "react";

/**
 * Returns a ref: set `.current = true` when the send succeeded. When the
 * component's effects are next cleaned up (the page is hidden or unmounted),
 * `reset` runs once.
 * @param {() => void} reset
 */
export function useResetAfterSend(reset) {
  const sent = useRef(false);
  const onLeave = useEffectEvent(reset);
  useEffect(
    () => () => {
      if (!sent.current) return;
      sent.current = false;
      onLeave();
    },
    [],
  );
  return sent;
}
