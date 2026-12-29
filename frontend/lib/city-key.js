// @ts-check

/**
 * Module:   lib/city-key
 * Purpose:  One notation-free form of a town's name, so two spellings of one
 *           town («תל אביב-יפו», «תל אביב - יפו») compare equal.
 * Does NOT: decide whether a name is a town: CitySearch does that.
 * Related:  components/CitySearch.jsx (the merge of its two lists),
 *           lib/use-pin-town.js; backend/app/routers/alerts.py _normalize_city.
 * History:  MEH-2318 (in CitySearch); MEH-4467 (moved here, shared).
 */

import { canonicalCity } from "@/data/cities";

const CITY_SEPARATORS = /[-־–—]/g; // hyphen, maqaf, en/em dash

/** @param {string | null | undefined} name */
export function cityKey(name) {
  return (name || "")
    .replace(/׳/g, "'")
    .replace(/״/g, '"')
    .replace(CITY_SEPARATORS, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Two names of one town, an old or a short one included («תל אביב» and
 * «תל אביב-יפו»), as town_key does on the server.
 * @param {string | null | undefined} one @param {string | null | undefined} other */
export function sameTown(one, other) {
  return cityKey(canonicalCity(one)) === cityKey(canonicalCity(other));
}
