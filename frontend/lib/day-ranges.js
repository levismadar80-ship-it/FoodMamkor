// @ts-check
/**
 * Module:   day-ranges
 * Purpose:  The rules of a day that holds a list of hour ranges (morning and
 *           evening, with a break between): the range «+» adds, whether «+» is
 *           offered, and what is wrong with a day. One set of rules for the
 *           opening hours and for the order hours.
 * Does NOT: know how either one is stored, or its defaults: each passes its own.
 * Related:  lib/hours-serialize.js (opening hours, a string),
 *           lib/order-window-editor.js (order hours, an object).
 * History:  MEH-1869, MEH-1870 (the rules), MEH-4467 (one copy of two).
 */
import { clockToMinutes } from "./hours";

/** @typedef {{ from: string, to: string }} Range */
/** @typedef {{ open?: boolean, ranges?: Range[] }} Day */
/** @typedef {{ index: number, reason: "invalid_range" | "invalid_overlap" }} DayIssue */

const LAST_MINUTE = 24 * 60 - 1;
const NEW_RANGE_LENGTH_MIN = 2 * 60;

const toHHMM = (/** @type {number} */ min) =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/**
 * @param {{ max: number, clock: RegExp, firstRange: () => Range }} rules
 *   max: ranges a day may hold · clock: what counts as an hour ·
 *   firstRange: the range a day starts with
 */
export function dayRangeRules({ max, clock, firstRange }) {
  /**
   * The range to append after `last`: starts where it ended (adjacency is
   * legal) and runs two hours, clamped to the end of the day. The default range
   * would collide with an existing morning block, an error the owner did not
   * cause. Null when no room is left: a 23:59-23:59 row would be invalid the
   * moment it appears.
   * @param {Range | undefined} last
   * @returns {Range | null}
   */
  const nextRange = (last) => {
    if (!last || !clock.test(last.to ?? "")) return firstRange();
    const from = clockToMinutes(last.to);
    if (from >= LAST_MINUTE) return null;
    return { from: toHHMM(from), to: toHHMM(Math.min(from + NEW_RANGE_LENGTH_MIN, LAST_MINUTE)) };
  };

  /**
   * Whether «+» is offered: under the cap AND with room left in the day. The
   * cap alone would offer an append that cannot give a valid range.
   * @param {Day | undefined} day
   */
  const canAddRange = (day) => {
    if (!day?.open) return false;
    const ranges = day.ranges ?? [];
    return ranges.length < max && nextRange(ranges.at(-1)) !== null;
  };

  /** @param {Day} day @returns {DayIssue["reason"] | null} */
  const problem = (day) => {
    const ranges = day.ranges ?? [];
    if (ranges.length === 0 || ranges.length > max) return "invalid_range";
    let prevTo = -1;
    for (const range of ranges) {
      const from = range?.from ?? "";
      const to = range?.to ?? "";
      if (!clock.test(from) || !clock.test(to) || clockToMinutes(to) <= clockToMinutes(from)) return "invalid_range";
      if (clockToMinutes(from) < prevTo) return "invalid_overlap";
      prevTo = clockToMinutes(to);
    }
    return null;
  };

  /**
   * The open days that cannot be saved, with WHY: a range that ends before it
   * starts and two that overlap are different mistakes with different messages.
   * Overlap and wrong order are one comparison; 13:00 → 13:00 is allowed.
   * @param {Day[]} days
   * @returns {DayIssue[]}
   */
  const dayIssues = (days) =>
    days.flatMap((day, index) => {
      const reason = day?.open ? problem(day) : null;
      return reason ? [{ index, reason }] : [];
    });

  return { nextRange, canAddRange, dayIssues };
}
