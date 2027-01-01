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

import { CITY_ALIASES } from "@/data/cities";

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

/** backend/app/data/cities.py city_key: cityKey, with «קריית» and a town whose
 *  parentheses were saved the wrong way round evened out too. Apart from cityKey
 *  because that one also matches half-typed names. @param {string | null | undefined} value */
function plainKey(value) {
  return cityKey((value || "").replace(/\s*\)([^()]*)\(/g, " ($1)")).replace(/(^|\s)(קרי)י(ת)(?=\s|$)/g, "$1$2$3"); // drop the double yod: a regex, not copy (MEH-1687)
}

const ALIAS_BY_KEY = new Map(Object.entries(CITY_ALIASES).map(([alias, city]) => [plainKey(alias), city]));

/**
 * The form a town is compared in everywhere on the site, the same as the
 * server's town_key (alias folded, then city_key), so «קרית גת» finds a row
 * saved as «קריית גת». Both sides run tests/fixtures/delivery_town_cases.json.
 * @param {string | null | undefined} value
 */
export function cityMatchKey(value) {
  const key = plainKey(value);
  const official = ALIAS_BY_KEY.get(key);
  return official ? plainKey(official) : key;
}

/** Two names of one town, an old or a short one included («תל אביב» and
 * «תל אביב-יפו»).
 * @param {string | null | undefined} one @param {string | null | undefined} other */
export function sameTown(one, other) {
  return cityMatchKey(one) === cityMatchKey(other);
}
