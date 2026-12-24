// @ts-check
/**
 * Module:   reveal-section
 * Purpose:  Jump to a section of the business page, opening its row first when
 *           it is one of the closed rows (delivery, pickup, hours, location).
 * Does NOT: hold the open state: BusinessInfo listens for the event below, and
 *           for taps on in-page links and changes of the address by itself.
 * Related:  ../components/BusinessInfo.jsx, ../ProducerDetail.jsx
 * History:  MEH-4467 (creation)
 */

export const REVEAL_EVENT = "mehamakor:reveal-section";

/** @param {string} id @param {ScrollIntoViewOptions} [options] */
export function revealSection(id, options = { block: "start" }) {
  window.dispatchEvent(new CustomEvent(REVEAL_EVENT, { detail: id }));
  document.getElementById(id)?.scrollIntoView(options);
}
