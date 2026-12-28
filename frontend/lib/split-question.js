// @ts-check
/**
 * Module:   split-question
 * Purpose:  A long confirm message in two parts: the question, which is the
 *           dialog's title, and the sentences after it, which are its body.
 *           The split is at the last «? », so the words stay one message key.
 * Does NOT: split a message with no sentence after its question.
 * Related:  components/ui/Dialog.jsx (`title`).
 */

/** @param {string} text @returns {[string, string]} */
export function splitQuestion(text) {
  const at = text.lastIndexOf("? ");
  return at < 0 ? [text, ""] : [text.slice(0, at + 1), text.slice(at + 2)];
}
