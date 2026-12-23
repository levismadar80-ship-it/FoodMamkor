// @ts-check
/**
 * Module:   city-label
 * Purpose:  The one place a town's shown name is chosen on a public page: the
 *           English name on /en, the stored Hebrew on /he. Sibling of
 *           category-label.js (same idea for categories).
 * Does NOT: change what is sent, matched, filtered or linked by. The stored
 *           Hebrew town stays the value everywhere; this is for text a person
 *           reads. Does not translate what a business wrote. A town TYPED in
 *           English is read by backend/app/data/english_places.py (MEH-3637).
 * Related:  data/place-names-en.json (the names), lib/place-names-context.js
 *           (client hook), lib/city-label-server.js (server), data/cities.js.
 * History:  MEH-4467 (creation, screen survey of 23/12 topic 7).
 */

/** @typedef {Readonly<Record<string, string>> | null | undefined} PlaceNames */

/**
 * A town's spelling reduced to what the list is keyed on: no quote marks or
 * parentheses, every dash a space, קריית written קרית. The same town is stored
 * as «פרדס חנה-כרכור» and «פרדס חנה כרכור».
 * @param {string} value
 */
export function foldPlace(value) {
  return value
    .replace(/['"׳״’`)]/g, "")
    .replace(/[\s(\-־–—]+/g, " ")
    .trim()
    .replace(/(^| )(קרי)י(?=ת( |$))/g, "$1$2");
}

/**
 * @template {string | null | undefined} T
 * @param {PlaceNames} names the English list, or null on a Hebrew page
 * @param {T} city the stored town
 * @returns {T | string} the name to show; what was given when there is no list
 *   (a Hebrew page) or the town is not on it
 */
export function cityLabel(names, city) {
  if (!names || !city) return city;
  const key = foldPlace(city);
  return Object.hasOwn(names, key) ? names[key] : city;
}
