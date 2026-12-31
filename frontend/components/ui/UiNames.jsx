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
import { Fragment } from "react";
import { splitUiNames } from "@/lib/ui-names";

/** @param {import("react").ReactNode} node @returns {import("react").ReactNode} */
export function uiNames(node) {
  if (Array.isArray(node)) return node.map((part, i) => (typeof part === "string" ? <Fragment key={`names-${i}`}>{uiNames(part)}</Fragment> : part));
  if (typeof node !== "string") return node;
  const pieces = splitUiNames(node);
  if (!pieces.some((piece) => piece.name)) return node;
  // One box, so a flex line (an icon beside its text) does not split the sentence.
  return <span>{pieces.map((piece, i) => (piece.name ? <strong key={i} className="font-semibold">{piece.text}</strong> : piece.text))}</span>;
}
