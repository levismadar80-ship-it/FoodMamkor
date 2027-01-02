// @ts-check
/**
 * Module:   amount-sentinel
 * Purpose:  Put an element where the amount goes in a translated sentence: the
 *           sentence is rendered with a marker, then split around it.
 * Used by:  components/DeliveryBlock.jsx (why a span and not <bdi> or isolate
 *           characters is written there), components/CardFulfillmentLine.jsx.
 * History:  MEH-1678 (creation); MEH-4467 (one copy instead of two).
 */

// Written as the ESCAPE "\u0000", never a literal NUL byte in the source: a
// raw NUL makes grep classify this file as binary, so the repo's documented
// navigation recipe (code-execution.md §15, `grep -rE "// MEH-[0-9]+:"`)
// prints "binary file matches" instead of this file's sentinel anchors and
// silently drops it from every such sweep. Same runtime value, ASCII source.
export const AMOUNT_SENTINEL = "\u0000";

/** @param {string} text */
export function splitAroundAmount(text) {
  const [before, after = ""] = text.split(AMOUNT_SENTINEL);
  return { before, after };
}
