// @ts-check
/**
 * Module:   use-busy-retry
 * Purpose:  the «נסו שוב» button of a failed load stays busy until the request
 *           answers, so a second failure does not look like a tap that did nothing.
 * Does NOT: fetch or repeat anything itself: `onRetry` sends the request.
 * Used by:  ui/ListLoadError.jsx, admin/AdminLoadError.jsx.
 */
import { useState } from "react";

/**
 * @param {(() => unknown) | null | undefined} onRetry
 */
export function useBusyRetry(onRetry) {
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    try {
      await onRetry?.();
    } finally {
      setBusy(false);
    }
  };
  return { busy, retry };
}
