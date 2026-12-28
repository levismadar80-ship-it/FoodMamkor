// @ts-check
/**
 * Module:   date-match
 * Purpose:  «מתי?» (MEH-4074): the server marks each business of a dated list
 *           `date_match` "day" (it can be received that day) or "arrangement"
 *           (it stated no day). The second group is shown last, under
 *           «בתיאום מראש», never hidden.
 * Does NOT: decide which group a business is in
 *           (backend/app/services/available_on.py does).
 */

/** Day matches first, by-arrangement last, each in the order it came. A
 * client-side sort (distance, rating) would otherwise mix the two.
 * @template T @param {T[]} items @returns {T[]} */
export function byDateMatch(items) {
  const late = items.filter(isByArrangement);
  return late.length ? [...items.filter((p) => !isByArrangement(p)), ...late] : items;
}

/** @param {any} item */
const isByArrangement = (item) => item?.date_match === "arrangement";

/** Whether the «בתיאום מראש» heading stands before this item.
 * @param {any[]} items @param {number} index */
export function startsArrangement(items, index) {
  return isByArrangement(items[index]) && !isByArrangement(items[index - 1]);
}
