// @ts-check
/**
 * Module:   ui-names
 * Purpose:  Which quoted words in a text are the name of a button, a tab or a
 *           field, so the screen shows them in bold and without quotation
 *           marks, as Google and Microsoft do (Sapir 31/12/2026).
 * Touches:  the list in lib/ui-names.json, built from the message files by
 *           __tests__/UiNames.test.jsx (WRITE_UI_NAMES=1). The server reads the
 *           file; a browser gets its own language's list with the page
 *           (lib/ui-names-list.browser.js), so no page's scripts carry it.
 * Does NOT: change the messages. They keep plain quotes, so an email, an aria
 *           label, llms.txt and the assistant read "שמירה" with no extra work.
 *           A quotation, or a product or group name, is not on the list and
 *           keeps its marks.
 * Related:  components/ui/UiNames.jsx (the bold), docs/COPY_STYLE.md §8.
 * History:  MEH-4467 (creation).
 */
import readNames from "#ui-names-list";

// A mark next to a space on its inside is a stray one (its pair is in a link beside this text), not the start of a name.
const QUOTED = /("(?!\s)[^"]+(?<!\s)"|“[^”]+”)/;

/** The label without the mark a sentence or a button adds at its end. @param {string} text */
export const bareName = (text) => text.trim().replace(/[.:?…]$/, "");

/** @type {string[] | undefined} */
let list;
/** @type {Set<string>} */
let names;

/** @param {string} text */
export function isUiName(text) {
  const now = readNames();
  if (now !== list) {
    list = now;
    names = new Set(now);
  }
  return names.has(bareName(text));
}

/** @param {string} text @returns {{ text: string, name: boolean }[]} the text in pieces; `name` = show in bold, marks already off */
export function splitUiNames(text) {
  return text
    .split(QUOTED)
    .filter(Boolean)
    .map((piece) => {
      const inside = QUOTED.test(piece) ? piece.slice(1, -1) : "";
      return isUiName(inside) ? { text: inside, name: true } : { text: piece, name: false };
    });
}
