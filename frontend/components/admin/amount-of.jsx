// @ts-check
/**
 * Module:   amount-of
 * Purpose:  An amount inside a translated sentence, in its own span so the
 *           currency sign stays on its side of the number.
 * Used by:  the admin billing page and its yearly card (`t.rich`).
 * History:  MEH-4467 (one copy instead of two).
 */
import { formatAgorot } from "@/lib/money";

/** @param {number} agorot */
export const amountOf = (agorot) =>
  function Amount() {
    return <span>{formatAgorot(agorot)}</span>;
  };
