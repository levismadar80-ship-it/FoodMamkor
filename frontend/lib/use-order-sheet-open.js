// @ts-check
"use client";
/**
 * Module:   use-order-sheet-open
 * Purpose:  Whether the order sheet is open on a business page. It shuts by
 *           itself when the cart empties, so a later «הוספה» does not pop the
 *           sheet open again on its own. It opens by itself once per
 *           `openRequests` step (`?order=open` from /cart), and only on a cart
 *           that holds something.
 * Does NOT: hold the picks (lib/use-order-cart.js) or render anything.
 * Related:  app/[locale]/producer/[id]/ProducerDetail.jsx (the one caller),
 *           components/public/OrderSheet.jsx («−» on the last line)
 * History:  MEH-4002 (creation: the sheet's lines got − n +, so the cart can
 *           empty while it is open; before, only «הסרה» on a day conflict and
 *           a sold-out reload could); MEH-4821 (`openRequests`)
 */

import { useState } from "react";

/**
 * @param {number} count how many items the cart holds now
 * @param {number} [openRequests] goes up each time the page is asked to open it
 * @returns {[boolean, (open: boolean) => void]}
 */
export default function useOrderSheetOpen(count, openRequests = 0) {
  const [open, setOpen] = useState(false);
  const [handled, setHandled] = useState(0);
  if (openRequests !== handled) {
    setHandled(openRequests);
    if (count > 0) setOpen(true);
  }
  // Set during render, not in an effect: React's "adjust state when a prop
  // changes" pattern, so there is no frame with an open sheet and no cart.
  if (count === 0 && open) setOpen(false);
  return [open, setOpen];
}
