// @ts-check
/**
 * Module:   nav-links
 * Purpose:  The one place that builds "navigate there" links (Waze + Google
 *           Maps) — from a map point, or from a text address when there is no
 *           point. Every surface that offers navigation calls these.
 * Does NOT: render the buttons (components/NavAppGlyphs.jsx AddressNavLinks,
 *           MiniMap, DeliveryBlock PickupRow do) or decide when to show them.
 * History:  MEH-2592 C (Google beside Waze) · MEH-2548 (address links for
 *           events) · MEH-2994 (three copies → this module; URLs unchanged) ·
 *           MEH-4784 (one link through several stops) · MEH-4467 (a buyer's
 *           flat, floor and door code stay out of the link).
 */

/** Links to a lat/lng point, or null when either coordinate is missing/NaN. */
export function coordsNavLinks(lat, lng) {
  if (lat == null || lng == null || isNaN(Number(lat)) || isNaN(Number(lng))) return null;
  return {
    waze: `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`,
    google: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`,
  };
}

/**
 * One Google Maps driving link through several points, in order: the last is
 * the destination, the rest are waypoints, and the start is left to Google
 * (where the visitor is). Google only: a Waze link takes one destination.
 * @param {{ lat: number, lng: number }[]} points
 * @returns {string | null}
 */
export function routeNavLink(points) {
  if (!points.length) return null;
  const at = points.map((p) => `${p.lat},${p.lng}`);
  const params = new URLSearchParams({ api: "1", destination: at[at.length - 1], travelmode: "driving" });
  if (at.length > 1) params.set("waypoints", at.slice(0, -1).join("|"));
  return `https://www.google.com/maps/dir/?${params}`;
}

/** Waze / Google Maps links built from a text address, for an event or
 *  experience with no map point. Empty parts are dropped; none left → null. */
export function addressNavLinks(...parts) {
  const q = parts.map((p) => (p || "").trim()).filter(Boolean).join(", ");
  if (!q) return null;
  const e = encodeURIComponent(q);
  return {
    waze: `https://waze.com/ul?q=${e}&navigate=yes`,
    google: `https://www.google.com/maps/search/?api=1&query=${e}`,
  };
}

// A door code: its word, up to two words between («קוד לבניין 123»), the code.
// A key or a safe is one too, but not in a street name («רחוב המפתח 5», «שדרות מפתח 3»).
const CODE_WORD = /(?:ו?(?:מפתח|כספת)|[והב]?(?:קודן|קוד|אינטרקום|לובי)|entry code|code|gate|intercom|lobby)/.source;
const CODE = new RegExp(`(^|[^\\p{L}])${CODE_WORD}(?:\\s+\\p{L}+){0,2}?(?:[\\s:.#*-]*[a-z]*\\d[a-z\\d#*]*)+`, "giu");
// A longer sentence about a code («קוד לדלת של הבניין 123») goes to its end.
const CODE_REST = new RegExp(`(^|[^\\p{L}])${CODE_WORD}(?!\\p{L}).*`, "iu");
const STREET_WORD = /(?:רחוב|רח['׳]|שדרות|סמטת)$/;
/** @param {string} part @param {RegExp} code */
const withoutCode = (part, code) =>
  part.replace(code, (hit, before, at) => (STREET_WORD.test(part.slice(0, at)) ? hit : before));
const INSIDE = /(^|[^\p{L}])(?:ו?דירה|ו?קומה|ו?כניסה|ו?בניין|apartment|apt|flat|floor|entrance|building)[\s:.]+\S+/giu;
// «הרצל 5א», «29 בנובמבר 5», "5 Herzl St". Never a number of four digits or one
// with # or *: that is a code written with no word before it.
const LEADING_NUMBER = /^\d{1,3}\s+/;
const STREET = /^\p{L}[\p{L}\s"'׳״.-]*?\d{1,3}[א-ת]?(?![\p{L}\d#*])/u;
const STREET_EN = /^\d{1,3}[a-z]?\s+[a-z][a-z\s.'-]*/i;

// A street that is itself a number: «רחוב 29 בנובמבר 5», «6092 12», «רחוב 105 בית 4».
// One space between words: deliveryNavLinks has already joined runs of them.
const STREET_OPENING = /(?:רחוב\s|רח['׳]\s)?(?:ה-|ה)?/.source;
const MONTH_OR_HOUSE = /(?:(?:ב(?:ינואר|פברואר|מרץ|מרס|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר)|בית)\s)?/.source;
const HOUSE = /\d{1,3}[א-ת]?(?![\p{L}\d#*])/u.source;
const STREET_NUMBERED = new RegExp(`^${STREET_OPENING}\\d{1,4}\\s${MONTH_OR_HOUSE}${HOUSE}`, "u");
// The house number first: «12 הרצל».
const STREET_NUMBER_FIRST = /^\d{1,3}[א-ת]?\s+[א-ת][\p{L}\s"'׳״.-]*/u;
const HOUSE_NUMBER = /^\d{1,3}[א-ת]?$/u;

const NEIGHBOURHOOD = /^(?:שכונת|שכונה|שכ['׳])(?!\p{L})/u;

/** @param {string | undefined} part */
function streetOf(part = "") {
  const numbered = part.match(STREET_NUMBERED)?.[0];
  if (numbered) return numbered;
  const lead = part.match(LEADING_NUMBER)?.[0] ?? "";
  const street = part.slice(lead.length).match(STREET)?.[0];
  return street ? lead + street : (part.match(STREET_EN) ?? part.match(STREET_NUMBER_FIRST))?.[0].trim();
}

/** The words before a number that is not a house number («הרצל 1500»).
 *  @param {string} part */
const nameOf = (part) => part.split(/[\d#*]/)[0].trim();

/** «12, הרצל»: the number was written first, so it goes after its street.
 *  @param {string[]} parts */
const numberAfterStreet = ([first = "", second, ...rest]) =>
  second && HOUSE_NUMBER.test(first) ? [second, first, ...rest] : [first, second, ...rest].filter(Boolean);

/**
 * Links to a buyer's delivery address. The form asks her for the apartment,
 * floor and entry code too: they stay on the screen for the courier, but the
 * code is not for Waze or Google. So only the first part goes out: a street
 * with its house number, or a place with no digit («מושב שדה יצחק»).
 * @param {string | null | undefined} address
 * @param {string | null | undefined} city
 */
export function deliveryNavLinks(address, city) {
  const parts = (address || "")
    .split(/[,\n;()|]/)
    .map((part) => withoutCode(withoutCode(part, CODE), CODE_REST).replace(INSIDE, "$1").replace(/\s+/g, " ").trim());
  const kept = parts.filter((part) => streetOf(part) || nameOf(part) || HOUSE_NUMBER.test(part));
  const [first, ...rest] = numberAfterStreet(kept);
  if (first === undefined) return addressNavLinks(city);
  const street = streetOf(first);
  if (street) return addressNavLinks(street, city);
  // «הרצל, 12»: the comma came between the street and its number.
  if (!/\d/.test(first) && HOUSE_NUMBER.test(rest[0] ?? "")) return addressNavLinks(`${first} ${rest[0]}`, city);
  // A later part is trusted only after a neighbourhood: «מושב נהלל, מפתח 123».
  return addressNavLinks(nameOf(first), NEIGHBOURHOOD.test(first) ? streetOf(rest[0]) : undefined, city);
}
