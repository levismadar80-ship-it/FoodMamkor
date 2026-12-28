// @ts-check
/**
 * Module:   card-view
 * Purpose:  How a phone shows a list of businesses: two in a row (the default)
 *           or one large card. One choice for every list, kept in this browser.
 *           The columns and the photo's shape are painted by CSS from
 *           <html data-card-view> (app/globals.css), which the script in <head>
 *           sets before the first paint, so a returning visitor's list does not
 *           change shape after it is drawn.
 *           Also: whether the map was opened from a list, so its way back is the
 *           browser's own Back, to the same place in the list; and the map link of
 *           the list on screen, for «מפה» in the bottom bar (BottomNav.jsx).
 * Does NOT: change anything from md up.
 * Related:  components/BusinessListBar.jsx (the control),
 *           components/BusinessCardGrid.jsx (the lists that follow it),
 *           lib/prehydration-flags-inline.js (the same key, written out;
 *           PrehydrationFlags.test.jsx holds the two equal).
 * History:  MEH-4467 (Sapir 28/12/2026).
 */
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
  const phone = useMediaQuery("(max-width: 767.98px)") === true;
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

const FRESH_MS = 15_000;
let leftListAt = 0;

/** A list's own map button was tapped. */
export const noteLeftListForMap = () => {
  leftListAt = Date.now();
};

/** This place in the browser's history, with the filters it shows in any order. */
const here = () => {
  const entry = /** @type {{ navigation?: { currentEntry?: { key: string } } }} */ (/** @type {unknown} */ (window)).navigation?.currentEntry?.key;
  return `${entry ?? window.history.length} ${[...new URLSearchParams(window.location.search)].map(String).sort().join("&")}`;
};
let openedFromList = "";

/** The map is on screen: remember this place if a list's map button led to it.
 *  Kept here and not in the component, because the map is hidden and shown again
 *  (Back from a business) and its line is drawn anew between its states. */
export const noteMapOpened = () => {
  if (Date.now() - leftListAt < FRESH_MS) openedFromList = here();
  // Without entry keys (older Safari) a later visit could look like this one.
  else if (!("navigation" in window)) openedFromList = "";
  leftListAt = 0;
};

/** Is one step Back the list, as it was left, with the same filters? */
export const listIsOneBack = () => openedFromList === here();
