// @ts-check
/**
 * MEH-4459: put a «?» right after the phrase it explains, inside an answer
 * that is plain text (FAQ answers are also read as text for JSON-LD, so they
 * carry no markup). `anchor` is its own message key, and a test checks it is
 * part of the answer; when it is missing the text comes back whole.
 *
 * @param {string} text
 * @param {string} anchor
 * @returns {[string, string] | null} the text up to and including the anchor, and the rest
 */
export function splitAfter(text, anchor) {
  if (!anchor) return null;
  const at = text.indexOf(anchor);
  if (at < 0) return null;
  const end = at + anchor.length;
  return [text.slice(0, end), text.slice(end)];
}
