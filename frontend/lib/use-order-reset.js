// @ts-check
"use client";

/**
 * Module:   use-order-reset
 * Purpose:  /producers' unfiltered list resets when its order changes (sort or
 *           distance origin), or when the server sends a new page under a
 *           non-default sort. The reset runs during render, in the render that
 *           shows the new order, not in an effect one frame later (MEH-4467,
 *           react-hooks/set-state-in-effect). The fetch of the new order stays
 *           in the caller's effect.
 * Related:  frontend/components/ProducersClient.jsx (MEH-1483, MEH-2294).
 */

import { useState } from "react";

/**
 * @param {{ sort: string, origin: string | null, items: unknown, page: number, pages: number, isDefault: boolean }} now
 * @param {(restoreServerPage: boolean) => void} reset  called during render; only setState calls
 */
export function useOrderReset(now, reset) {
  const [seen, setSeen] = useState(now);
  const orderChanged = seen.sort !== now.sort || seen.origin !== now.origin;
  const pageChanged = seen.items !== now.items || seen.page !== now.page || seen.pages !== now.pages;
  if (orderChanged || pageChanged) {
    setSeen(now);
    // A new server page under the default order changes nothing (as before).
    if (orderChanged || !now.isDefault) reset(now.isDefault);
  }
}
