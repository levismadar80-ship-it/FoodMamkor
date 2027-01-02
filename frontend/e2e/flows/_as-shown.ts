/**
 * Module:   _as-shown
 * Purpose:  A text from messages/he.json as the screen draws it: the name of a
 *           button, a tab or a tag is bold there, with no quotation marks
 *           (components/ui/UiNames.jsx). A spec that looks for the text itself
 *           never finds it, and a `toHaveCount(0)` on it proves nothing.
 * Related:  lib/ui-names.js (which words are names).
 * History:  MEH-4467 (creation).
 */
import { splitUiNames } from "../../lib/ui-names.js";

export const asShown = (text: string) => splitUiNames(text).map((piece) => piece.text).join("");
