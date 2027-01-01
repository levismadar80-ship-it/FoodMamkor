// @ts-check
/**
 * Module:   address-line
 * Purpose:  One printed «street, city» line on every screen: the city is
 *           added only when the street a business typed does not already end
 *           with it, so «הרצל 5, חיפה» never reads «הרצל 5, חיפה, חיפה»
 *           (MEH-3959), nor «הרצל 5, תל אביב, תל אביב-יפו».
 *           `fullAddress` joins the two address fields of an order form.
 * Does NOT: decide what is public — callers pass the street only where the
 *           API sent it.
 * Related:  backend/app/services/address_line.py (the same rule for emails
 *           and the order page's pickup line);
 *           tests/fixtures/address_line_cases.json holds the two together.
 * History:  MEH-3959 (creation) · MEH-4467 (labelNamesCity moved to
 *           lib/label-names-city.js: its town list is not for every page) ·
 *           MEH-4467 (fullAddress; another spelling of the town is the same
 *           town, lib/town-key.js).
 */

import { townKey } from "@/lib/town-key";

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
 * The town is the last comma part, the last words, or what follows a house
 * number. Without a comma or a number another spelling does not count: «שדרות
 * רעות» is a street in מודיעין-מכבים-רעות.
 * @param {string | null | undefined} address
 * @param {string | null | undefined} city
 */
export function endsInCity(address, city) {
  const street = trimEnd(squash(address));
  const town = squash(city);
  if (!street || !town) return false;
  const last = street.split(",").pop() || "";
  const key = townKey(town);
  if (townKey(last) === key || street.endsWith(` ${town}`) || street.endsWith(` ב${town}`)) return true;
  const words = last.split(" ");
  const number = words.map((word) => /\d/.test(word)).lastIndexOf(true);
  return number >= 0 && townKey(words.slice(number + 1).join(" ")) === key;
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
