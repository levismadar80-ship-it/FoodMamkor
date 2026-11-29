// @ts-check
"use client";
/**
 * Module:   use-order-sheet-open
 * Purpose:  Whether the order sheet is open on a business page. It shuts by
 *           itself when the cart empties, so a later «הוספה» does not pop the
 *           sheet open again on its own.
 * Does NOT: hold the picks (lib/use-order-cart.js) or render anything.
 * Related:  app/[locale]/producer/[id]/ProducerDetail.jsx (the one caller),
 *           components/public/OrderSheet.jsx («−» on the last line)
 * History:  MEH-4002 (creation: the sheet's lines got − n +, so the cart can
 *           empty while it is open; before, only «הסרה» on a day conflict and
 *           a sold-out reload could)
 */

import { useState } from "react";

/**
 * @param {number} count how many items the cart holds now
 * @returns {[boolean, (open: boolean) => void]}
 */
export default function useOrderSheetOpen(count) {
  const [open, setOpen] = useState(false);
  // Set during render, not in an effect: React's "adjust state when a prop
  // changes" pattern, so there is no frame with an open sheet and no cart.
  if (count === 0 && open) setOpen(false);
  return [open, setOpen];
}
