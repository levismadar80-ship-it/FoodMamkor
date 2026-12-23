// @ts-check
/**
 * Module:   typed-dir
 * Purpose:  The `dir` of a field a person types a name or a description into:
 *           "rtl" once the text starts in Hebrew, else the page's direction.
 *           So the example of an empty field follows the page (on the left on
 *           /en), and Hebrew typed there still keeps its full stop and
 *           parentheses on the right side.
 * Does NOT: ever answer "ltr", so on /he English typed first stays as it was;
 *           dir="auto" would flip it, and would also move an empty field's
 *           example to the left on /he.
 * History:  MEH-4467 (creation).
 */

const FIRST_LETTER = /[A-Za-z\u05D0-\u05EA]/;

/** @param {string | null | undefined} value @returns {"rtl" | undefined} */
export function typedDir(value) {
  const first = FIRST_LETTER.exec(value ?? "")?.[0];
  return first && first >= "\u05D0" ? "rtl" : undefined;
}
