// @ts-check
/**
 * Module:   latin-prefix
 * Purpose:  «לכתוב ל-Hill Bakery», not «לכתוב לHill Bakery»: a Hebrew prefix
 *           joined to a Latin name gets a hyphen. Wrap the finished text, so
 *           the English site (no Hebrew prefix in it) is left as it is.
 * Related:  backend/app/services/latin_prefix.py (the same rule in emails)
 * History:  MEH-4467 (creation)
 */
const GLUED = /(?<![\p{L}\p{N}_/%=.-])([ובהלמשכ]{1,3})(?=[A-Za-z])/gu;

/** @param {string} text @returns {string} */
export function hyphenBeforeLatin(text) {
  return text.replace(GLUED, "$1-");
}
