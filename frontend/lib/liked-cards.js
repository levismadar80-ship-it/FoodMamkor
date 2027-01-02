// @ts-check
/**
 * Module:   liked-cards
 * Purpose:  What a visitor swiped right on in «הפתיעו אותי», kept in this
 *           browser only, newest first. A card whose offer is over (a bag after
 *           its pickup, a group buy after its last day) leaves by itself.
 * Does NOT: call the API or reach the account: saved items there are recipes,
 *           events and experiences only. The price is not kept, because it
 *           changes; the page she opens says it.
 * Related:  lib/surprise-deck.js, components/surprise/LikedCards.jsx,
 *           lib/browser-storage.js (goes on sign-out). Named in /privacy
 *           (sections.cookies.storage_14).
 * History:  02/01/2027 (creation).
 *
 * @typedef {{ key: string, type: string, title: string, href: string, image: string | null, who: string | null, city: string | null, until: string | null }} LikedCard
 */
import { notifyClientStore } from "@/lib/use-client-store";

const LIKED_CARDS_KEY = "liked_cards";
export const LIKED_CARDS_MAX = 50;

/** @param {unknown} value */
const textOrNull = (value) => (typeof value === "string" && value ? value : null);

/** What is stored can be old or edited: only a whole card with a path of this site is drawn.
 * @param {any} raw @returns {LikedCard | null} */
function readCard(raw) {
  const { key, type, title, href } = raw ?? {};
  if (![key, type, title, href].every((value) => textOrNull(value))) return null;
  if (!/^\/(?![/\\])/.test(href)) return null;
  return { key, type, title, href, image: textOrNull(raw.image), who: textOrNull(raw.who), city: textOrNull(raw.city), until: textOrNull(raw.until) };
}

/** @param {string} stored @param {number} now ms @returns {LikedCard[]} newest first */
export function parseLikedCards(stored, now) {
  try {
    const list = JSON.parse(stored || "[]");
    if (!Array.isArray(list)) return [];
    return /** @type {LikedCard[]} */ (list.map((raw) => readCard(raw)).filter(Boolean))
      .filter((card) => !card.until || Date.parse(card.until) > now)
      .slice(0, LIKED_CARDS_MAX);
  } catch {
    // garbled: an empty list, as for a new visitor
    return [];
  }
}

/** The stored text itself, for `useStoredValue` (the same text = the same value). */
export function readLikedCards() {
  // eslint-disable-next-line no-restricted-syntax -- read through useStoredValue (empty until hydrated) or inside a tap
  return window.localStorage.getItem(LIKED_CARDS_KEY) ?? "";
}

/** @param {(cards: LikedCard[]) => LikedCard[]} change @returns {boolean} false when the browser refused to keep it */
function update(change) {
  try {
    const cards = change(parseLikedCards(readLikedCards(), Date.now()));
    window.localStorage.setItem(LIKED_CARDS_KEY, JSON.stringify(cards));
  } catch {
    // storage blocked or full: the caller says it was not kept
    return false;
  }
  notifyClientStore();
  return true;
}

/** @param {import("@/lib/surprise-deck").DeckItem} item */
export function addLikedCard({ key, type, title, href, image, who, city, endsAt }) {
  const card = { key, type, title, href, image, who, city, until: endsAt?.toISOString() ?? null };
  return update((cards) => [card, ...cards.filter((other) => other.key !== key)].slice(0, LIKED_CARDS_MAX));
}

/** @param {string} key @returns {boolean} false when it is still kept: the browser refused */
export function removeLikedCard(key) {
  try {
    // Nothing to take off (it was never kept): no write, so no failure to tell.
    if (!readLikedCards().includes(JSON.stringify(key))) return true;
  } catch {
    // storage blocked: nothing could have been kept in it
    return true;
  }
  return update((cards) => cards.filter((card) => card.key !== key));
}
