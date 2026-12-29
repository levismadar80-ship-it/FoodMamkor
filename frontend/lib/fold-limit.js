// @ts-check
/**
 * Module:   fold-limit
 * Purpose:  How many rows a list opens with, when the rest wait behind a
 *           «show more» button. One row is never left behind it: the button
 *           takes the row's place and costs a tap (docs/DESIGN.md «A fold
 *           hides two rows or more»).
 * Does NOT: draw the button (components/ui/ShowMore.jsx).
 * Related:  components/ReviewsSection.jsx,
 *           app/[locale]/producer/[id]/components/ProducerActivities.jsx,
 *           components/DeliveryBlock.jsx (areas, cities, pickup points;
 *           `foldLimit` only, those lists also close again)
 * History:  27/12/2026 (MEH-4467): «הצגת כל 3 הביקורות» stood on a business
 *           page to hide one review.
 */

import { useState } from "react";

/**
 * @param {number} total rows in the whole list
 * @param {number} limit rows it opens with when more are waiting
 * @returns {number}
 */
export function foldLimit(total, limit) {
  return total === limit + 1 ? total : limit;
}

/**
 * The same as state. A list that grows while it is on the screen (a review sent
 * from the page, a second read that answers later) never takes a row away.
 * @param {number} total
 * @param {number} limit
 * @returns {{ first: number, shown: number, showAll: () => void }} `first`: rows
 *   it opens with; `shown`: rows to draw now (Infinity once opened)
 */
export function useFold(total, limit) {
  const [open, setOpen] = useState(false);
  const [most, setMost] = useState(limit);
  const first = foldLimit(total, most);
  if (first > most) setMost(first);
  return { first, shown: open ? Infinity : first, showAll: () => setOpen(true) };
}
