// @ts-check
import { israelToday } from "@/lib/israel-date";

// MEH-532: seasonal placeholders for the producer-registration description
// field. One concrete first-person story per season, rotated by the month so the
// placeholder feels current when the form loads. The stories themselves live in
// messages/*.json under auth.register.producer.description_placeholder.<season>
// (MEH-3158: copy in code cannot be translated); this module only picks the season.
//
// Month windows (Date.getMonth() is 0-indexed):
//   Spring 2..4   (March-May)
//   Summer 5..7   (June-August)
//   Fall   8..10  (September-November)
//   Winter else  (December-February)

/** @typedef {"spring" | "summer" | "fall" | "winter"} PlaceholderSeason */
export const PLACEHOLDER_SEASONS = Object.freeze(/** @type {PlaceholderSeason[]} */ (["spring", "summer", "fall", "winter"]));

// MEH-1988: the month is Israel's, not the browser's. `israelToday` returns
// `YYYY-MM-DD`, so characters 5..7 are the 1-indexed month — minus one to match
// the 0-indexed windows documented above, which are left exactly as they were.
//
// The stake here is genuinely small, and saying so is the point: the worst case
// this prevents is a viewer abroad seeing the neighbouring season's placeholder
// for a few hours around a month boundary. It is here because the repo now has
// ONE owner for "what day is it in Israel" and a second private implementation
// is the drift shape MEH-1983 was, not because this was hurting anyone.
/** @returns {PlaceholderSeason} */
export function getPlaceholderSeason(now = new Date()) {
  const month = Number(israelToday(now).slice(5, 7)) - 1;
  if (month >= 2 && month <= 4) return "spring";
  if (month >= 5 && month <= 7) return "summer";
  if (month >= 8 && month <= 10) return "fall";
  return "winter";
}
