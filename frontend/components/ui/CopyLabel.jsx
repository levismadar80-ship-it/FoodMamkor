// @ts-check
/**
 * Module:   CopyLabel
 * Purpose:  The inside of every «העתקה» button: the copy icon at rest, and a
 *           check that pops in once the text has really reached the clipboard,
 *           beside the caller's own words («הועתק»).
 * Does NOT: copy anything or time the flip back (the caller owns `copied`,
 *           with `lib/clipboard.js`), choose the button's look (`ui/Button.jsx`
 *           or the caller's class), or announce anything: the words name the
 *           button, the icons are hidden from screen readers.
 * Related:  app/globals.css `.copy-check-pop` (the pop, none under reduced
 *           motion) · __tests__/CopyLabel.test.jsx
 * History:  Sapir 07/12/2026, thread «Add small delightful touches to the site».
 */
import { Check, Copy } from "@phosphor-icons/react";

const ICON_SIZE = 16;

/**
 * @param {{ copied: boolean, label: import("react").ReactNode, copiedLabel: import("react").ReactNode, size?: number }} props
 */
export default function CopyLabel({ copied, label, copiedLabel, size = ICON_SIZE }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {copied ? (
        <Check key="check" size={size} weight="bold" aria-hidden="true" data-copy-icon="check" className="copy-check-pop shrink-0" />
      ) : (
        <Copy key="copy" size={size} aria-hidden="true" data-copy-icon="copy" className="shrink-0" />
      )}
      {copied ? copiedLabel : label}
    </span>
  );
}
