// @ts-check
// Apart from dates.js on purpose: every public list reads that file before the
// page has loaded, and only the admin's time fields need this one.
import { parseNaiveUtc } from "./dates";
import { formatEventDate } from "./format-date";
import { israelToday } from "./israel-date";

/**
 * The other way of israelWallClockToIso: an instant from the server → the Israel wall clock a
 * DateTimeField holds ("2027-01-16T10:00"). "" for anything unparseable.
 * @param {string | null | undefined} iso
 */
export function isoToIsraelWallClock(iso) {
  const at = parseNaiveUtc(iso);
  if (!at) return "";
  // Hebrew writes a night hour as «0:30»; the field needs two digits.
  const time = formatEventDate(at.toISOString(), "he", { timeStyle: "short" }).padStart(5, "0");
  return `${israelToday(at)}T${time}`;
}
