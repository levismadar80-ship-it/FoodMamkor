// @ts-check
/**
 * Module:   toggle-in-set
 * Purpose:  A new Set with one item switched: out if it was in, in if it was
 *           not. For ticked rows and filter chips kept in React state.
 * Does NOT: change the Set it was given.
 * History:  MEH-4467 (ten places had their own copy).
 */

/**
 * @template T
 * @param {Iterable<T>} items
 * @param {T} item
 * @returns {Set<T>}
 */
export function toggleInSet(items, item) {
  const next = new Set(items);
  if (!next.delete(item)) next.add(item);
  return next;
}
