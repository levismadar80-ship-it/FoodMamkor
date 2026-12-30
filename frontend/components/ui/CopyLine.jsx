// @ts-check
/**
 * Module:   CopyLine
 * Purpose:  A link to copy, whole, in a box of its own, with the copy icon at
 *           the end of the same box. The text is right there, so the icon needs
 *           no word beside it; the word stays as its name for a screen reader.
 * Does NOT: send or share the link (the caller's buttons under it), or shorten
 *           it. Where the text to copy is NOT on screen (a ready message, a
 *           caption), or copying is the only thing to do, the button keeps its
 *           word: ui/CopyButton without `iconOnly`.
 * Related:  components/ui/CopyButton.jsx; components/mcp/ServerUrl.jsx (the
 *           same pattern, with its own line breaks).
 * History:  MEH-4467 (Sapir 30/12/2026: the copy icon alone is understood and
 *           should not take a row; found on the order page, applied to the site).
 */
import { Fragment } from "react";
import CopyButton from "@/components/ui/CopyButton";
import { urlParts } from "@/components/mcp/ServerUrl";

/**
 * A link's text, in pieces: a new line starts before a "/", never inside a
 * word (Safari split «ruach» after its «c»).
 * @param {{ url: string }} props
 */
export function LinkText({ url }) {
  return urlParts(url).map((part, i) => (
    <Fragment key={`${i}-${part}`}>
      {i > 0 && <wbr />}
      <span className="inline-block max-w-full">{part}</span>
    </Fragment>
  ));
}

/**
 * @param {{
 *   value: string,
 *   testId: string,
 *   labels: { copy: string, copied: string, copyFailed: string },
 *   className?: string,
 *   onCopied?: () => void,
 * }} props
 */
export default function CopyLine({ value, testId, labels, className = "text-xs", onCopied }) {
  const id = `${testId}-url`;
  return (
    <div className="flex flex-wrap items-center gap-1 rounded-md bg-background ps-2">
      {/* Such a link opens private details: Clarity records page text unless told not to. */}
      <p id={id} dir="ltr" data-clarity-mask="true" data-testid={id} className={`min-w-0 grow basis-0 py-2 text-text [overflow-wrap:anywhere] ${className}`}>
        <LinkText url={value} />
      </p>
      <CopyButton value={value} testId={testId} labels={labels} describedBy={id} variant="ghost" iconOnly onCopied={onCopied} className="min-w-touch shrink-0" />
    </div>
  );
}
