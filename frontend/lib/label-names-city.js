// @ts-check
/**
 * Module:   label-names-city
 * Purpose:  Whether an owner's label for a pickup point already names its city,
 *           so the page does not print the city twice.
 * Does NOT: build the «street, city» line (lib/address-line.js). Kept out of
 *           that file on purpose: many pages load it first, and the town list
 *           here is needed only where pickup points are drawn (MEH-4277 budget).
 * Related:  lib/pickup-point-name.js (the one caller) ·
 *           lib/towns-holding-a-town.json
 * History:  MEH-4016 (creation, in DeliveryBlock) · MEH-4735 (moved to
 *           address-line.js) · MEH-4467 («גן יבנה» does not name «יבנה»; own file)
 */
import TOWN_DATA from "./towns-holding-a-town.json";

// MEH-4016: does the owner's label already name the city? Whole segments only
// (split on «·», commas, slashes, parentheses, dashes with spaces), so «יהוד»
// does not match «יהוד-מונוסון» and «עכו» does not match «עכוז». A segment that
// starts or ends with the city as its own word counts too («דוכן חיפה»).
// Two linear passes (sonarjs/super-linear-regex): a spaced dash becomes «·»,
// then split on the one-character separators. Segments are trimmed below.
const SPACED_DASH = / [-–] /g;
const LABEL_SEPARATOR = /[·,|/()]/;
// MEH-4467: towns whose name holds another town as a whole word («גן יבנה»,
// «יבנה»). A label naming one of these does not name the shorter town.
// The list is lib/towns-holding-a-town.json; AddressLine.test.js holds it to
// backend/app/data/city_coordinates.json.
export const TOWNS_HOLDING_A_TOWN = TOWN_DATA.towns;
// MEH-4467: joined towns that people call by the first name («מודיעין» for
// «מודיעין-מכבים-רעות»). A list and not a rule: «אלי» does not name «אלי-עד».
const CALLED_BY_FIRST_NAME = new Set(TOWN_DATA.called_by_first_name);
/** @param {string} label @param {string} city @returns {boolean} */
export function labelNamesCity(label, city) {
  const target = city.trim().replace(/\s+/g, " ");
  if (!target) return false;
  const first = target.replace(SPACED_DASH, "-").split("-")[0];
  if (CALLED_BY_FIRST_NAME.has(target.replace(SPACED_DASH, "-")) && labelNamesCity(label, first)) return true;
  const longer = TOWNS_HOLDING_A_TOWN.filter((town) => town.startsWith(`${target} `) || town.endsWith(` ${target}`));
  return label
    .replace(/\s+/g, " ")
    .replace(SPACED_DASH, "·")
    .split(LABEL_SEPARATOR)
    .map((seg) => seg.trim().replace(/\s+/g, " "))
    // «נקודת איסוף באבן יהודה»: the «ב» of «in» is glued to the town. At the
    // end only: «בעלי המשק» does not name «עלי».
    .some((seg) => seg === target || seg === `ב${target}`
      || ((seg.startsWith(`${target} `) || seg.endsWith(` ${target}`) || seg.endsWith(` ב${target}`)) && !longer.some((town) => seg.includes(town))));
}
