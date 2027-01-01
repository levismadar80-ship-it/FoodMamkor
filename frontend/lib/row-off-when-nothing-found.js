// @ts-check
/** A search that found nothing (Sapir 30/12): the ways on are in the empty state
 *  alone, on the first screen. Only once every part has answered, or the loading
 *  cards jump up; a filter on a search that did find leaves the row (issue 8593). */
export function rowOffWhenNothingFound(/** @type {boolean} */ isEmpty, /** @type {string} */ query, /** @type {{ pending: boolean }[]} */ searches) {
  return isEmpty && query && !searches.some((search) => search.pending) ? "hidden" : "";
}
