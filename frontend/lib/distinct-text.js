// @ts-check
/**
 * Module:   distinct-text
 * Purpose:  Decide whether a second line of text says anything the first one
 *           does not, so a card never shows the same words twice (MEH-4451:
 *           a group buy titled «ארגז אבוקדו, 5 ק"ג» whose product is
 *           «ארגז אבוקדו, 5 ק"ג» rendered both lines).
 * Does NOT: judge near-synonyms. Only the same words, ignoring case, spacing,
 *           punctuation and the kind of quote mark, count as the same.
 */

/** @param {unknown} value */
function key(value) {
  return String(value ?? "")
    .normalize("NFC")
    .toLowerCase()
    // A dot between digits is a number («5.5»), not punctuation.
    .replace(/(\d)\.(?=\d)/g, "$1\u0000")
    .replace(/[׳״"'`״׳.,;:!?·•—–\-()[\]«»]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * True when both strings carry the same words.
 * @param {unknown} a
 * @param {unknown} b
 */
export function sameText(a, b) {
  const ka = key(a);
  return ka !== "" && ka === key(b);
}

/**
 * `value`, or null when it is empty or only repeats one of `others`.
 * @param {string | null | undefined} value
 * @param {...(string | null | undefined)} others
 */
export function distinctFrom(value, ...others) {
  if (!key(value)) return null;
  return others.some((o) => sameText(value, o)) ? null : /** @type {string} */ (value);
}
