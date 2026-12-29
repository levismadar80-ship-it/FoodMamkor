// @ts-check
/**
 * Module:   address-line
 * Purpose:  One printed «street, city» line on every screen: the city is
 *           added only when the street a business typed does not already end
 *           with it, so «הרצל 5, חיפה» never reads «הרצל 5, חיפה, חיפה»
 *           (MEH-3959).
 *           `fullAddress` joins the two address fields of an order form.
 * Does NOT: decide what is public — callers pass the street only where the
 *           API sent it.
 * Related:  backend/app/services/address_line.py (the same rule for emails
 *           and the order page's pickup line).
 * History:  MEH-3959 (creation) · MEH-4467 (labelNamesCity moved to
 *           lib/label-names-city.js: its town list is not for every page) ·
 *           MEH-4467 (fullAddress).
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
 * True when the address already ends in its city: «הרצל 5, חיפה», «שוק
 * האיכרים בחיפה» (MEH-4467). For a screen that prints the two apart.
 * @param {string | null | undefined} address
 * @param {string | null | undefined} city
 */
export function endsInCity(address, city) {
  const street = trimEnd(squash(address));
  const town = squash(city);
  if (!street || !town) return false;
  const last = street.split(",").pop()?.trim();
  return last === town || street.endsWith(` ${town}`) || street.endsWith(` ב${town}`);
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
  if (endsInCity(street, town)) return street;
  return [street, town].filter(Boolean).join(", ");
}

// The server's limit on an order's address (delivery_address, 300), less the
// «, » between the two fields.
const JOIN = ", ";
export const ADDRESS_ROOM = 298;

/**
 * The street and the details for the courier, as the one address an order has.
 * @param {string | null | undefined} street
 * @param {string | null | undefined} details
 */
export function fullAddress(street, details) {
  const first = trimEnd((street || "").trim());
  // Details with no street are not an address: the server refuses an empty one.
  return first && [first, (details || "").trim()].filter(Boolean).join(JOIN);
}
