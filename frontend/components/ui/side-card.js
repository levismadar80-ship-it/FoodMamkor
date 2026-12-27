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
