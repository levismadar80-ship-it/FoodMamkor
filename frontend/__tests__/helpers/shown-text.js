/**
 * A message as the page shows it: the name of a button, a tab or a field has
 * lost its quotation marks and is bold (components/ui/UiNames.jsx, MEH-4467).
 */
import { splitUiNames } from "@/lib/ui-names";

/** The text a reader sees for a message. */
export const shown = (text) => splitUiNames(text).map((piece) => piece.text).join("");

/** A matcher for getByText: the innermost element that reads as this message. */
export function shownText(text) {
  const want = shown(text).replace(/\s+/g, " ").trim();
  const reads = (el) => el.textContent.replace(/\s+/g, " ").trim() === want;
  return (_own, el) => reads(el) && ![...el.children].some(reads);
}
