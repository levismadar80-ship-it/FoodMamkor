// @ts-check
/**
 * Module:   count-letters
 * Purpose:  How many letters a text holds, counted as the server counts them
 *           (_LETTER_REGEX in backend/app/schemas/schemas.py: Hebrew, Latin,
 *           Arabic), for the server's floor of 3 letters. "." or "123" has none.
 *           LetterCountContract.test.js holds the two classes to each other.
 * History:  MEH-4467 (one owner; a category name in Arabic was refused by a
 *           second copy that knew only Hebrew and Latin).
 */
const LETTER = /[\u05d0-\u05eaa-zA-Z\u0621-\u063f\u0641-\u064a\u066e-\u066f\u0671-\u06d3]/g;

/** @param {string} text */
export const countLetters = (text) => (text.match(LETTER) || []).length;
