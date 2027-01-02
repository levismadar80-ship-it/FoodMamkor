// @ts-check
"use client";
/**
 * Module:   use-price-jump-ask
 * Purpose:  Pause a save until the owner confirms an unusual price.
 * Does NOT: render the question or decide the price threshold.
 * Related:  components/dashboard/PriceJumpAsk.jsx, lib/price-jump.js
 * History:  MEH-4821
 */
import { useState } from "react";

import { priceJumps } from "@/lib/price-jump";

/** @typedef {import("@/lib/price-jump").PriceChange} PriceChange */

/** `sure` is null when no price is far, so an ordinary save goes on at once;
 * otherwise a promise of her answer. `ask` is the open question. */
export function usePriceJumpAsk() {
  const [ask, setAsk] = useState(/** @type {{ jumps: PriceChange[], answer: (yes: boolean) => void } | null} */ (null));
  /** @param {PriceChange[]} changes @returns {Promise<boolean> | null} */
  const sure = (changes) => {
    const jumps = priceJumps(changes);
    if (jumps.length === 0) return null;
    return new Promise((resolve) => {
      setAsk({ jumps, answer: (yes) => { setAsk(null); resolve(yes); } });
    });
  };
  return { sure, ask };
}
