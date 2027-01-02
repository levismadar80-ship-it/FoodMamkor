// @ts-check
/**
 * Module:   data/cities
 * Purpose:  The towns of the pick list, and the everyday names and
 *           neighbourhoods that stand for a town.
 * Does NOT: hold a list. All three are written from the server's
 *           (backend/app/data/cities.py) by scripts/shared_constants.py.
 * Related:  lib/town-key.js (when two names are one town).
 * History:  MEH-2797 (the delivery checker needs the everyday names, because a
 *           row saved before MEH-2602 keeps its old spelling); MEH-4467 (the
 *           lists are generated, they were typed here a second time).
 */
import { CITY_ALIASES } from "./cities-from-server.js";

export { CITY_ALIASES, ISRAEL_CITIES, TOWN_OF_PART } from "./cities-from-server.js";

/** The one spelling a city is matched on: a known alias folds to its official
 *  name, anything else is returned trimmed. Deliberately does NOT invent a
 *  city — an unknown name comes back as given, so the checker keeps answering
 *  «no» for a town the business genuinely does not serve.
 *  @param {string | null | undefined} value */
export function canonicalCity(value) {
  const cleaned = (value || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return cleaned;
  return CITY_ALIASES[cleaned] || cleaned;
}
