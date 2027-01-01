// @ts-check

/**
 * Module:   lib/city-key
 * Purpose:  One notation-free form of a town's name, so two spellings of one
 *           town («תל אביב-יפו», «תל אביב - יפו») compare equal.
 * Does NOT: decide whether a name is a town: CitySearch does that.
 * Related:  lib/town-key.js (the rule itself), components/CitySearch.jsx (the
 *           merge of its two lists), lib/use-pin-town.js.
 * History:  MEH-2318 (in CitySearch); MEH-4467 (moved here, shared; then the
 *           one town rule of lib/town-key.js).
 */

import { plainTownKey, townKey } from "@/lib/town-key";

export { plainTownKey as cityKey };

/** Two names of one town, an old or a short one included («תל אביב» and
 * «תל אביב-יפו»), as town_key does on the server.
 * @param {string | null | undefined} one @param {string | null | undefined} other */
export function sameTown(one, other) {
  return townKey(one) === townKey(other);
}
