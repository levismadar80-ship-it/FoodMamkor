// @ts-check
/**
 * Module:   offer-search
 * Purpose:  What the header's search searches on each offers page. ONE list:
 *           the header takes its words from it, and the page takes its fields
 *           from it, so the bar can never name one thing and search another
 *           (Sapir 22/12).
 * Does NOT: ask the server. It matches only rows already loaded for the
 *           active city, day and status.
 * Related:  lib/use-scoped-search.jsx (the page side), components/Header.jsx,
 *           __tests__/SearchScopeParity.test.jsx (every hub tab is listed).
 */
import { normalizeBusinessText as normalize } from "./business-find-keywords";
import { withoutPrefix, wordForms } from "./hebrew-search";

/** Words that name the kind itself: true of every row, written in none of them.
 * The server's KIND_WORDS (offer_search.py); the same fixture tests both. */
export const KIND_WORDS = {
  event: ["אירוע", "אירועים"],
  experience: ["חוויה", "חוויות", "סדנה", "סדנת", "סדנאות"],
  group_buy: ["קבוצה", "קבוצת", "קבוצות", "רכישה"],
  rescue: ["סל", "סלי", "סלים", "הפתעה"],
};

/**
 * @param {any[]} rows @param {string} query @param {(row: any) => unknown[]} fields
 * @param {string[]} [kindWords]
 * @returns {any[]}
 */
export function offersMatching(rows, query, fields, kindWords = []) {
  const words = normalize(query).split(" ").filter(Boolean)
    .filter((word) => !kindWords.includes(word) && !kindWords.includes(withoutPrefix(word))).map(wordForms);
  if (!words.length) return rows;
  return rows.filter((row) => {
    const haystack = normalize(fields(row).flat().filter((field) => typeof field === "string").join(" "));
    return words.every((forms) => forms.some((form) => haystack.includes(form)));
  });
}

/** @param {any} row */
export const groupBuySearchFields = (row) => [row.title, row.product_name, row.producer_name, row.city, row.description, row.pickup_location?.city];
/** @param {any} row */
export const rescueSearchFields = (row) => [row.item_name, row.typical_items, row.producer?.name, row.producer?.location_city, row.producer?.city];
/** @param {any} row */
export const eventSearchFields = (row) => [row.title, row.category, row.producer_name, row.city, row.location, row.description];
/** @param {any} row */
export const experienceSearchFields = (row) => [row.title, row.category, row.host?.producer_name, row.host?.name, row.city, row.description];

/**
 * Keys are paths without the locale; the words live in search.offer_scope.
 * @type {Record<string, { label: string, placeholder: string, fields: (row: any) => unknown[], kindWords: string[] }>}
 */
export const SEARCH_SCOPES = {
  "/events": { label: "events_label", placeholder: "events_placeholder", fields: eventSearchFields, kindWords: KIND_WORDS.event },
  "/experiences": { label: "experiences_label", placeholder: "experiences_placeholder", fields: experienceSearchFields, kindWords: KIND_WORDS.experience },
  "/group-buys": { label: "groups_label", placeholder: "groups_placeholder", fields: groupBuySearchFields, kindWords: KIND_WORDS.group_buy },
  "/rescue": { label: "bags_label", placeholder: "bags_placeholder", fields: rescueSearchFields, kindWords: KIND_WORDS.rescue },
};
