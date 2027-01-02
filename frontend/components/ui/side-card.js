// @ts-check
/**
 * Module:   side-card
 * Purpose:  The one place that says how a side column stays on screen while the
 *           page beside it scrolls: the details card of an event, a workshop, a
 *           group buy and a surprise bag, and a recipe's ingredients. Each page
 *           wrote it for itself; the list pages did the same with their filter
 *           row, and a computer lost it on the first scroll (Sapir 26/12).
 *           From lg only: below it the column is part of the page, and the
 *           action has a bar of its own at the bottom.
 * Guard:    scripts/checks/discovery-bar-guard.sh (check_sticky)
 */
export const SIDE_CARD_STICKY = "lg:sticky lg:top-24";

/**
 * A bar fixed to the bottom of a page with a 320px side column (`max-w-7xl px-4`):
 * from lg it stands in that column, under the side card, not over the text.
 * The percentage is of the bar itself, so a scrollbar does not shift it.
 * @param {boolean} sideColumn whether this page draws that column.
 */
export const sideColumnBar = (sideColumn) =>
  sideColumn ? "lg:justify-end lg:px-[calc(max(0px,(100%-80rem)/2)+1rem)] lg:[&>*]:max-w-80" : "";

/**
 * The page's card in two parts: the title, then the facts and the action. On a
 * phone they are one card, one under the other; from lg the title stands on the
 * page itself and the facts are the side card.
 * @param {boolean} joined whether the second part follows on a phone
 */
export const splitCardHead = (joined) =>
  `max-lg:relative max-lg:border max-lg:border-border max-lg:bg-surface max-lg:p-4 ${joined ? "max-lg:rounded-t-xl max-lg:border-b-0" : "max-lg:rounded-xl"}`;
export const SPLIT_CARD_BODY = "border border-border bg-surface max-lg:rounded-b-xl max-lg:border-t-0 lg:rounded-lg lg:shadow-lg";
