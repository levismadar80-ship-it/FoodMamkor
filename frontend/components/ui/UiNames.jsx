// @ts-check
/**
 * Module:   UiNames
 * Purpose:  A text on the screen with the names of buttons, tabs and fields in
 *           bold instead of in quotation marks: {uiNames(t("hint"))}.
 * Does NOT: touch anything but strings: an element, or a string the list does
 *           not know, comes back as it was.
 * Related:  lib/ui-names.js (which words are names).
 * History:  MEH-4467 (creation).
 */
import { Fragment, isValidElement } from "react";
import { isUiName, splitUiNames } from "@/lib/ui-names";

/** A link whose words are a name: the link already marks it, so the marks around it go. @param {any} part */
const isNamedLink = (part) => isValidElement(part) && isUiName([/** @type {any} */ (part.props).children].flat().join(""));

/** @param {import("react").ReactNode[]} parts */
const withoutMarksAroundLinks = (parts) =>
  parts.map((part, i) => {
    if (typeof part !== "string") return part;
    const start = part.startsWith('"') && isNamedLink(parts[i - 1]) ? 1 : 0;
    return part.slice(start, part.endsWith('"') && isNamedLink(parts[i + 1]) ? -1 : undefined);
  });

/** @param {import("react").ReactNode} node @returns {import("react").ReactNode} */
export function uiNames(node) {
  if (Array.isArray(node)) return withoutMarksAroundLinks(node).map((part, i) => (typeof part === "string" ? <Fragment key={`names-${i}`}>{uiNames(part)}</Fragment> : part));
  if (typeof node !== "string") return node;
  const pieces = splitUiNames(node);
  if (!pieces.some((piece) => piece.name)) return node;
  // One box, so a flex line (an icon beside its text) does not split the sentence.
  return <span>{pieces.map((piece, i) => (piece.name ? <strong key={i} className="font-semibold">{piece.text}</strong> : piece.text))}</span>;
}
