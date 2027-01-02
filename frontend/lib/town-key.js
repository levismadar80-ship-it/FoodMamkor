// @ts-check
/**
 * Module:   town-key
 * Purpose:  Whether two town names are one town, however each was spelled:
 *           quote marks, dashes, a trailing dot, «קריית» / «קרית» and the
 *           everyday names (data/cities.js CITY_ALIASES) all fold to one key.
 * Touches:  nothing (pure).
 * Does NOT: read English names: the town field (components/CitySearch.jsx)
 *           hands out the stored Hebrew name, and the server reads the rest.
 * Related:  backend/app/data/cities.py city_key, town_key, town_keys and
 *           backend/app/utils/text_marks.py (the same rule on the server);
 *           tests/fixtures/town_key_cases.json holds the two sides together.
 * History:  Refs MEH-4467 (creation; the key moved here from
 *           order-delivery-days.js, CitySearch.jsx, DeliveryChecker.jsx and
 *           handover-options.js, which each had one).
 */

import { CITY_ALIASES, TOWN_OF_PART } from "@/data/cities";

const EDGE = " .,;:!?";

/** Without a regex, so a long run of spaces stays linear. @param {string} text */
function withoutEdgeMarks(text) {
  let start = 0;
  let end = text.length;
  while (start < end && EDGE.includes(text[start])) start += 1;
  while (end > start && EDGE.includes(text[end - 1])) end -= 1;
  return text.slice(start, end);
}

/**
 * The name with its notation evened out, aliases not folded: what a list of
 * towns is searched on. The server's `city_key`.
 * @param {string | null | undefined} value
 */
export function plainTownKey(value) {
  const text = (value || "")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g, "")
    .replace(/[׳’‘`´ʼ′]/g, "'")
    .replace(/[״”“„″]|''/g, '"')
    .replace(/[-־–—]/g, " ")
    .replace(/\s+/g, " ")
    // «יקנעם )מושבה(»: the official list stored some names with the brackets turned.
    .replace(/ ?\)([^()]*)\(/g, (_all, inner) => ` (${inner.trim()})`);
  return withoutEdgeMarks(text)
    .replace(/(^|\s)(קרי)י(ת)(?=\s|$)/g, "$1$2$3") // drop the double yod: a regex, not copy (MEH-1687)
    .replace(/(^|\s)((?:נ|תק)(ו))(ה)(?=\s|$)/g, "$1$2$3$4") // «נוה ים» is «נווה ים»: a regex, not copy
    .toLowerCase();
}

const ALIAS_BY_KEY = new Map(Object.entries(CITY_ALIASES).map(([alias, city]) => [plainTownKey(alias), plainTownKey(city)]));

/** The form two town names are compared in. @param {string | null | undefined} value */
export function townKey(value) {
  const key = plainTownKey(value);
  return ALIAS_BY_KEY.get(key) ?? key;
}

/**
 * Count a town once, retaining its first display name. A neighbourhood
 * may match a wider delivery area but is not an alias of its parent.
 * Only use this on a list of names, never to select a fee or a day.
 * @param {ReadonlyArray<{city?: string | null} | null> | null | undefined} areas
 * @returns {string[]}
 */
export function distinctDeliveryTowns(areas) {
  const names = new Map();
  for (const area of areas || []) {
    const name = area?.city?.trim();
    const key = townKey(name);
    if (key && !names.has(key)) names.set(key, name);
  }
  return [...names.values()];
}

const WHOLE_BY_KEY = new Map(Object.entries(TOWN_OF_PART).map(([part, town]) => [part, plainTownKey(town)]));

/**
 * The keys a buyer's town answers to, its own first: «יפו» is «יפו», then
 * «תל אביב-יפו». One way only. [] for an empty name.
 * @param {string | null | undefined} value
 * @returns {string[]}
 */
export function townKeys(value) {
  const key = townKey(value);
  if (!key) return [];
  const whole = WHOLE_BY_KEY.get(key);
  return whole ? [key, whole] : [key];
}

/**
 * Whether a place (a shop, an event) is in the town she asked for: «יפו» is in
 * «תל אביב-יפו». The server's filter: app/data/cities.py places_within.
 * @param {string | null | undefined} place
 * @param {string | null | undefined} asked
 */
export function isInTown(place, asked) {
  return Boolean(asked) && townKeys(place).includes(townKey(asked));
}

/**
 * The first item whose town reaches the buyer's: the town's own, else that of
 * the town it is part of.
 * @template T
 * @param {T[] | null | undefined} items
 * @param {(item: T) => string | null | undefined} townOf
 * @param {string | null | undefined} city
 * @returns {T | undefined}
 */
export function findByTown(items, townOf, city) {
  for (const key of townKeys(city)) {
    const found = (items || []).find((item) => townKey(townOf(item)) === key);
    if (found !== undefined) return found;
  }
  return undefined;
}
