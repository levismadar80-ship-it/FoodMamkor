// @ts-check
/**
 * Module:   hebrew-lang
 * Purpose:  The `lang` of a text that a business or a customer wrote. The
 *           English site shows those texts in Hebrew, and without the mark a
 *           screen reader reads them with an English voice, which says nothing
 *           (WCAG 3.1.2, MEH-4467): `<p lang={hebrewLang(text)}>{text}</p>`.
 * Does NOT: mark our own strings (messages/*.json are already in the page's
 *           language) or set the direction (`dir="auto"` / <bdi> do that).
 * History:  MEH-4467 (creation).
 */

/**
 * @param {string | null | undefined} text
 * @returns {"he" | undefined}  undefined: no Hebrew letter, so the page's language stands
 */
export function hebrewLang(text) {
  return /[\u05d0-\u05ea]/.test(text ?? "") ? "he" : undefined;
}
