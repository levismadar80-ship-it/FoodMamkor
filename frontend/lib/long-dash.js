// @ts-check
/**
 * Module:   lib/long-dash
 * Purpose:  Swap long dashes for commas in a text its owner wrote, when the
 *           owner asks for it (MEH-3652).
 * Does NOT: run on its own. The site never edits an owner's words.
 * Related:  backend/app/services/ai_text.py strip_long_dash, the same rules
 *           for text the model wrote.
 */

// No lookbehind here: Safari before 16.4 fails to parse it.
const DAY = "(?:יום\\s+)?(?:ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת|[א-ו]['׳])";
const UNIT = "[^\\wא-ת\\s.,!?:;)\"]?"; // one sign beside a number: a currency, a percent
const DASHES = "[ \\t\\u00A0]*[\\u2014\\u2013][ \\t\\u00A0]*";
const NUMBER_RANGE = new RegExp(`(\\d${UNIT})${DASHES}(?=${UNIT}\\d)`, "g");
// A chain of days is one match, so «ראשון, שני, שלישי» with dashes stays whole.
const DAY_RANGE = new RegExp(`(^|[^א-ת])(${DAY}(?:${DASHES}${DAY})+)(?![א-ת])`, "g");
const DASH = new RegExp(DASHES, "g");
// A dash that opens a line is a list marker, so a character must come before
// it. A dash alone in brackets is a sign, not a pause, and stays.
const CLAUSE =
  /([^\s(])(?:(?:[ \t\u00A0]*\u2014)+[ \t\u00A0]*|[ \t\u00A0]+\u2013[ \t\u00A0]+)(?=([^\s)]))/g;
const PAUSE = /[.,!?:;…]/;

/** @param {string} text */
const withShortRanges = (text) =>
  text
    .replace(NUMBER_RANGE, "$1\u2013")
    .replace(DAY_RANGE, (_, before, days) => before + days.replace(DASH, "\u2013"));

/** @param {string} text */
export function hasLongDash(text) {
  return withShortRanges(text).search(CLAUSE) !== -1;
}

/** @param {string} text */
export function replaceLongDashes(text) {
  return withShortRanges(text).replace(CLAUSE, (_, before, after) => {
    if (PAUSE.test(after)) return before;
    return PAUSE.test(before) ? `${before} ` : `${before}, `;
  });
}
