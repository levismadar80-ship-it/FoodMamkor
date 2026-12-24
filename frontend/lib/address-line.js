// @ts-check
/**
 * Module:   address-line
 * Purpose:  One printed «street, city» line on every screen: the city is
 *           added only when the street a business typed does not already end
 *           with it, so «הרצל 5, חיפה» never reads «הרצל 5, חיפה, חיפה»
 *           (MEH-3959).
 * Does NOT: decide what is public — callers pass the street only where the
 *           API sent it.
 * Related:  backend/app/services/address_line.py (the same rule for emails
 *           and the order page's pickup line).
 * History:  MEH-3959 (creation) · MEH-4735 (labelNamesCity, moved from
 *           components/DeliveryBlock.jsx: the Markdown twin asks it too) ·
 *           MEH-4467 («גן יבנה» does not name «יבנה»).
 */

/** @param {string | null | undefined} text */
function squash(text) {
  return (text || "").split(/\s+/).filter(Boolean).join(" ");
}

/** Drops trailing spaces, commas and full stops, without a regex (linear). @param {string} text */
function trimEnd(text) {
  let end = text.length;
  while (end > 0 && " ,.".includes(text[end - 1])) end -= 1;
  return text.slice(0, end);
}

/**
 * «<address>, <city>», without repeating a city the address already carries.
 * A street NAMED after a city («דרך חיפה 5») still gets the city.
 * @param {string | null | undefined} address
 * @param {string | null | undefined} city
 * @returns {string}
 */
export function addressLine(address, city) {
  const street = trimEnd(squash(address));
  const town = squash(city);
  if (street && town) {
    const last = street.split(",").pop()?.trim();
    if (last === town || street.endsWith(` ${town}`)) return street;
  }
  return [street, town].filter(Boolean).join(", ");
}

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
// AddressLine.test.js holds the list to backend/app/data/city_coordinates.json.
export const TOWNS_HOLDING_A_TOWN = [
  "אבן ספיר", "אבני איתן", "אחוזת ברק", "באר אורה", "בית חירות", "בית קשת", "בני ברק", "גבע בנימין",
  "גבע כרמל", "גן יבנה", "גנות הדר", "גשר הזיו", "טירת כרמל", "טל שחר", "כפר מצר", "מגדל העמק", "מגן שאול",
  "מעגן מיכאל", "מצפה אביב", "מצפה אילן", "מצפה יריחו", "מצפה נטופה", "מצפה רמון", "מצפה שלם", "נווה אבות",
  "נווה אור", "נווה אטיב", "נווה אילן", "נווה איתן", "נווה זוהר", "נווה זיו", "נווה חריף", "נווה ים",
  "נווה ימין", "נווה ירק", "נווה מבטח", "נווה מיכאל", "ניצן ב'", "עין דור", "עין חצבה", "עין כרמל",
  "עין שריד", "פני חבר", "קבוצת יבנה", "רמות השבים", "רמות מאיר", "רמות מנשה", "רמות נפתלי", "רמת מגשימים",
  "שדה ניצן", "שדי חמד", "שדמות דבורה", "שדמות מחולה", "שלווה במדבר", "תל קציר", "תלמי אלעזר",
];
/** @param {string} label @param {string} city @returns {boolean} */
export function labelNamesCity(label, city) {
  const target = city.trim().replace(/\s+/g, " ");
  if (!target) return false;
  const longer = TOWNS_HOLDING_A_TOWN.filter((town) => town.startsWith(`${target} `) || town.endsWith(` ${target}`));
  return label
    .replace(/\s+/g, " ")
    .replace(SPACED_DASH, "·")
    .split(LABEL_SEPARATOR)
    .map((seg) => seg.trim().replace(/\s+/g, " "))
    .some((seg) => seg === target
      || ((seg.startsWith(`${target} `) || seg.endsWith(` ${target}`)) && !longer.some((town) => seg.includes(town))));
}
