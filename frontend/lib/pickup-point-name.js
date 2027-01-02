// @ts-check
/**
 * Module:   pickup-point-name
 * Purpose:  What to print as a pickup point's name. The owner types it freely,
 *           so it often holds what the point's own fields hold too («נקודת
 *           איסוף באבן יהודה · יום חמישי», city «אבן יהודה», pickup day
 *           «חמישי»). Every place that prints the name beside the city or the
 *           pickup days asks here, so each is said once.
 *           An order keeps the joined line as text: placeOnce shows it.
 * Does NOT: change the stored label, or print the days (PickupSchedule.jsx).
 *           Pass `days` only where PickupSchedule stands beside the name: with
 *           no schedule there, the name is the only place the day is said.
 * Related:  lib/label-names-city.js · components/PickupSchedule.jsx ·
 *           components/DeliveryBlock.jsx PickupRow ·
 *           map/components/MapPickedCardPanel.jsx
 * History:  MEH-4467 (creation, Sapir 27/12 «איסוף ביום חמישי מופיע כפול»)
 */
import { addressLine } from "./address-line.js";
import { labelNamesCity } from "./label-names-city.js";
import { DELIVERY_DAYS } from "./server-lists.js";

// The separators stay in the split, so what is left keeps its own.
const SEPARATORS = /( ?[·|,] ?| [-–] )/;
const DAY_LEAD = /^(?:איסוף )?(?:עצמי )?ב?(?:יום|ימי|ימים) /;
const DAY_NAMES = new Set(DELIVERY_DAYS);

/**
 * The week days a segment is made of («איסוף בימי שלישי וחמישי»), or null when
 * it says anything else too (an hour, a range, a place).
 * @param {string} segment @returns {string[] | null}
 */
function daysOnly(segment) {
  const words = segment.replace(DAY_LEAD, "").split(/[ /]+/).map((word) => (DAY_NAMES.has(word) ? word : word.replace(/^ו/, "")));
  return words.every((word) => DAY_NAMES.has(word)) ? words : null;
}

/**
 * The label without the parts that only repeat the pickup days. All or
 * nothing: one day the field does not hold, and the label stays as typed.
 * @param {string} label @param {string[]} days @returns {string}
 */
function withoutDays(label, days) {
  const parts = label.replace(/\s+/g, " ").trim().split(SEPARATORS);
  const said = parts.map((part, i) => (i % 2 === 0 ? daysOnly(part) : null));
  const named = said.flatMap((d) => d ?? []);
  if (named.length === 0 || !named.every((d) => days.includes(d))) return label;
  let out = "";
  parts.forEach((part, i) => {
    if (i % 2 === 0 && !said[i]) out += (out ? parts[i - 1] : "") + part;
  });
  return out;
}

/**
 * The name to print and the city to print beside it: null when the name
 * already says it, or when the city is the name.
 * @param {{ label?: string | null, city?: string | null } | null | undefined} point
 * @param {{ days?: (string | null)[] | null }} [shown] `days`: the pickup days printed beside the name
 * @returns {{ name: string, city: string | null }}
 */
export function pointNameParts(point, { days = null } = {}) {
  const city = (point?.city ?? "").trim();
  const known = /** @type {string[]} */ ((days ?? []).filter(Boolean));
  const label = (point?.label ?? "").trim();
  const name = known.length > 0 ? withoutDays(label, known) : label;
  if (!name) return { name: city, city: null };
  return { name, city: city && !labelNamesCity(name, city) ? city : null };
}

/**
 * «צפון, חיפה»: a pickup point in her own words, as one line. `cityLabel`
 * names the town in the page's language (useCityLabel); without it the town is
 * as stored.
 * @param {{ label?: string | null, city?: string | null }} point
 * @param {(city: string) => string} [cityLabel]
 */
export function pickupPointName(point, cityLabel = String) {
  const { name, city } = pointNameParts(point);
  return city ? `${name}, ${cityLabel(city)}` : cityLabel(name);
}

/**
 * The same with the street, when the caller may show it: «שוק הנמל, הנמל 4, חיפה».
 * @param {{ label?: string | null, address?: string | null, city?: string | null }} point
 * @param {(city: string) => string} [cityLabel]
 */
export function pickupPointLine(point, cityLabel = String) {
  const address = point.address?.trim();
  if (!address) return pickupPointName(point, cityLabel);
  const label = point.label?.trim();
  return [label, addressLine(address, label ? pointNameParts(point).city : point.city)].filter(Boolean).join(", ");
}

/**
 * An order's kept «name, street, city» text (place_label) without a last city
 * that the text before it already says. For display only: orders of one place
 * are matched by the kept text (lib/order-day.js). A street named after the
 * city («חיפה 5, חיפה») does not say it. Twin of place_once in
 * backend/app/services/address_line.py; both run tests/fixtures/label_names_city.json.
 * @param {string | null | undefined} text
 */
export function placeOnce(text) {
  const kept = text ?? "";
  const cut = kept.lastIndexOf(", ");
  if (cut < 0) return kept;
  const before = kept.slice(0, cut);
  const city = kept.slice(cut + 2).trim();
  const said = before.split(",").filter((part) => !(part.trim().startsWith(`${city} `) && /\d/.test(part))).join(",");
  return labelNamesCity(said, city) ? before : kept;
}
