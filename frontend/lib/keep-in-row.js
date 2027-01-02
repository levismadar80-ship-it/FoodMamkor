// @ts-check
/**
 * Module:   keep-in-row
 * Purpose:  Bring the picked item of a sideways row into the row, along the row
 *           only. scrollIntoView, also with block "nearest", moves the page when
 *           the row is below the screen: the orders page opened scrolled down to
 *           the days of «מה להכין», its tabs under the header (2/1/2027).
 * Touches:  the scroll place of the row it is given.
 * Does NOT: scroll the page, or move focus.
 * Related:  components/ui/PillTabs.jsx, components/ui/PillChoice.jsx
 * History:  Refs MEH-4467 (creation; the code of PillTabs, MEH-4464)
 */

/** @param {Element | null | undefined} row @param {Element | null | undefined} item */
export function keepInRow(row, item) {
  if (!row || !item) return;
  const frame = row.getBoundingClientRect();
  const box = item.getBoundingClientRect();
  if (box.left < frame.left) row.scrollBy({ left: box.left - frame.left - 8 });
  else if (box.right > frame.right) row.scrollBy({ left: box.right - frame.right + 8 });
}
