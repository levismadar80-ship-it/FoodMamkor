// @ts-check
/**
 * Module:   card-view
 * Purpose:  How a phone shows a list of businesses: two in a row (the default)
 *           or one large card. One choice for every list, kept in this browser.
 *           The columns and the photo's shape are painted by CSS from
 *           <html data-card-view> (app/globals.css), which the script in <head>
 *           sets before the first paint, so a returning visitor's list does not
 *           change shape after it is drawn.
 *           Also: the map link of the list on screen, for «מפה» in the bottom
 *           bar (BottomNav.jsx).
 * Does NOT: change anything from md up.
 * Related:  components/BusinessListBar.jsx (the control),
 *           components/BusinessCardGrid.jsx (the lists that follow it),
 *           lib/prehydration-flags-inline.js (the same key, written out;
 *           PrehydrationFlags.test.jsx holds the two equal).
 * History:  MEH-4467 (Sapir 28/12/2026).
 */
import { narrowerThan } from "@/lib/screen-widths";
import { createContext, useContext } from "react";
import { notifyClientStore, useMediaQuery, useStoredValue } from "@/lib/use-client-store";

export const CARD_VIEW_KEY = "meh_card_view";
export const LARGE = "large";
export const TWO = "two";

/** @typedef {"two" | "large"} CardView */

const readView = () => (document.documentElement.getAttribute("data-card-view") === LARGE ? LARGE : TWO);

/** @returns {CardView} */
export const useCardView = () => useStoredValue(/** @type {() => CardView} */ (readView), TWO);

/** @param {CardView} view */
export function setCardView(view) {
  const root = document.documentElement;
  if (view === LARGE) root.setAttribute("data-card-view", LARGE);
  else root.removeAttribute("data-card-view");
  try {
    if (view === LARGE) window.localStorage.setItem(CARD_VIEW_KEY, LARGE);
    else window.localStorage.removeItem(CARD_VIEW_KEY);
  } catch {
    // Private mode or storage off: the choice holds for this visit.
  }
  notifyClientStore();
}

/** True inside a list that follows the choice (BusinessCardGrid.jsx). */
export const FollowsCardView = createContext(false);

/** Is this card drawn large right now: a list that follows the choice, on a phone. */
export function useIsLargeCard() {
  const follows = useContext(FollowsCardView);
  const view = useCardView();
  const phone = useMediaQuery(narrowerThan("md")) === true;
  return follows && phone && view === LARGE;
}

/** @type {string | null} */
let listMap = null;

/** The list on screen opens the map with its own filters. Returns the undo.
 *  @param {string} href */
export function offerListMap(href) {
  listMap = href;
  notifyClientStore();
  return () => {
    if (listMap !== href) return;
    listMap = null;
    notifyClientStore();
  };
}

const readListMap = () => listMap;
/** The map link of the list on screen, or null on a page with no list. */
export const useListMap = () => useStoredValue(readListMap, null);
