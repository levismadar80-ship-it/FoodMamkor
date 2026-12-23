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
 *           components/DeliveryBlock.jsx: the Markdown twin asks it too).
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
/** @param {string} label @param {string} city @returns {boolean} */
export function labelNamesCity(label, city) {
  const target = city.trim().replace(/\s+/g, " ");
  if (!target) return false;
  return label
    .replace(/\s+/g, " ")
    .replace(SPACED_DASH, "·")
    .split(LABEL_SEPARATOR)
    .map((seg) => seg.trim().replace(/\s+/g, " "))
    .some((seg) => seg === target || seg.startsWith(`${target} `) || seg.endsWith(` ${target}`));
}
