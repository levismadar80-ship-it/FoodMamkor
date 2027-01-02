// @ts-check
/**
 * Module:   personal-match
 * Purpose:  The «התאמה אישית» quiz's data: the answers kept on this device,
 *           the /producers query that finds the businesses they match, and
 *           the re-order that puts those businesses first. Rule-based; no AI.
 * Touches:  localStorage key `personal_match_v1` (this device only).
 * Does NOT: hide a business (re-order only); decide what an allergen-free
 *           product is (the server's allergen_free param, MEH-4360, reading
 *           natural_search.allergen_free_product); render (PersonalMatchSheet.jsx).
 * Related:  components/ProducersClient.jsx and components/surprise/SurpriseDeck.jsx (the callers),
 *           backend/app/routers/producers.py `allergen_free`.
 * History:  MEH-4360 (creation, Sapir approved the copy 6/12 and placement A).
 */

import SHARED from "@/lib/server-constants.json";

export const STORAGE_KEY = "personal_match_v1";

/**
 * On /producers the quiz shows only once the catalogue has this many published
 * businesses; on the swipe page /surprise it is open to all (Sapir 02/01/2027)
 * (Sapir 7/12: with too few businesses the answers have little to re-order).
 * The server sends the count with the page, so the chip is in or out of the
 * first frame and never pops in.
 */
export const PERSONAL_MATCH_MIN_BUSINESSES = 100;

/** @param {number} total published businesses in the whole catalogue */
export function personalMatchOn(total) {
  return Number(total) >= PERSONAL_MATCH_MIN_BUSINESSES;
}

/** Q1, one choice. The value is the /producers diet param, or "" for none. */
export const DIET_OPTIONS = ["vegan", "vegetarian", "gluten_free", "lactose_free", "no_added_sugar", ""];
/** Q2, several: the codes the «סינון» panel offers too (backend/app/allergens.py). */
export const ALLERGEN_OPTIONS = /** @type {string[]} */ (SHARED.filter_allergens);
/** The ones shown at once; the rest open with «עוד אלרגיות». */
export const COMMON_ALLERGENS = /** @type {string[]} */ (SHARED.common_allergens);
/** Q4, one choice. */
export const RECEIVE_OPTIONS = ["delivery", "pickup", "both"];

/**
 * @typedef {{ diet: string, allergens: string[], city: string, receive: string }} Profile
 */

/** @returns {Profile} */
export function emptyProfile() {
  return { diet: "", allergens: [], city: "", receive: "both" };
}

/**
 * A stored value is untrusted (an old version, a hand edit): keep only what
 * the quiz can offer.
 * @param {any} raw
 * @returns {Profile | null}
 */
export function cleanProfile(raw) {
  if (!raw || typeof raw !== "object") return null;
  const diet = DIET_OPTIONS.includes(raw.diet) ? raw.diet : "";
  const allergens = Array.isArray(raw.allergens)
    ? ALLERGEN_OPTIONS.filter((c) => raw.allergens.includes(c))
    : [];
  const city = typeof raw.city === "string" ? raw.city.trim().slice(0, 60) : "";
  const receive = RECEIVE_OPTIONS.includes(raw.receive) ? raw.receive : "both";
  const profile = { diet, allergens, city, receive };
  return isEmptyProfile(profile) ? null : profile;
}

/** @param {Profile} p */
function isEmptyProfile(p) {
  return !p.diet && p.allergens.length === 0 && !p.city && p.receive === "both";
}

/** @param {Profile | null} profile */
export function saveProfile(profile) {
  try {
    if (profile && !isEmptyProfile(profile)) {
      globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
    } else {
      globalThis.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // private mode / quota: the quiz still works for this visit
  }
}

/**
 * Where the business must be, for the chosen way of receiving.
 * @param {Profile} p
 * @returns {Record<string, any>}
 */
function placeParams(p) {
  if (!p.city) {
    if (p.receive === "delivery") return { has_delivery: true };
    if (p.receive === "pickup") return { pickup_points: true };
    return {};
  }
  if (p.receive === "delivery") return { delivery_city: p.city };
  if (p.receive === "pickup") return { cities: [p.city], pickup_points: true };
  return { near_city: p.city };
}

/**
 * The GET /producers params whose answer is the set of matching businesses.
 * Every param is an existing listing filter, so a match means exactly what
 * the same chip means on the page.
 * @param {Profile} p
 * @returns {Record<string, any>}
 */
export function matchParams(p) {
  const params = { ...placeParams(p) };
  if (p.diet) params[p.diet] = true;
  if (p.allergens.length) params.allergen_free = p.allergens;
  return params;
}

/**
 * The businesses in `items` that matched first, each group in its own order.
 * Nothing is dropped.
 * @template {{ id: string }} T
 * @param {T[]} items
 * @param {Set<string>} matchIds
 * @returns {T[]}
 */
function matchFirst(items, matchIds) {
  if (!matchIds.size) return items;
  const hit = [];
  const rest = [];
  for (const item of items) (matchIds.has(item.id) ? hit : rest).push(item);
  return hit.length ? [...hit, ...rest] : items;
}

/**
 * The list /producers shows with a profile set. On a filtered list (`whole`
 * false) the matches inside it move first. On the whole catalogue, which
 * arrives page by page, the matches are the first rows, so one on page 5
 * is not left out of sight, and the rest follow without them.
 * @template {{ id: string }} T
 * @param {T[]} items
 * @param {{ matched: T[], matchIds: Set<string>, whole: boolean }} match
 * @returns {T[]}
 */
export function orderForMatch(items, { matched, matchIds, whole }) {
  if (!matchIds.size) return items;
  if (!whole) return matchFirst(items, matchIds);
  return [...matched, ...items.filter((p) => !matchIds.has(p.id))];
}
