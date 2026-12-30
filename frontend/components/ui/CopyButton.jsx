"use client";
// @ts-check
/**
 * Module:   CopyButton
 * Purpose:  The one «העתקה» button: copies a fixed text through
 *           lib/clipboard.js, reads «הועתק» for two seconds, and says how to
 *           copy by hand when the copy fails. A screen reader hears which
 *           text it copies through `describedBy` (the id of the box that
 *           shows it), since a page can hold several of them.
 * Does NOT: hold copy (the caller passes its translated labels), or show the
 *           text it copies (the caller's box does).
 * Related:  lib/clipboard.js (the site's one copy helper; called straight
 *           from the tap, no await before it), components/mcp/ServerUrl.jsx
 *           (first caller). The copied / copy-failed state is
 *           lib/use-copied.js, shared with the buttons that need their own
 *           layout or failure message.
 * History:  MEH-2109 (Sapir 11/12/2026, a copy button under each MCP server
 *           address on /mcp).
 */
import useCopied from "@/lib/use-copied";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import CopyLabel from "@/components/ui/CopyLabel";

/**
 * @param {{
 *   value: string,
 *   testId: string,
 *   labels: { copy: string, copied: string, copyFailed: string },
 *   describedBy?: string,
 *   variant?: string,
 *   className?: string,
 *   iconOnly?: boolean,
 *   onCopied?: () => void,
 * }} props
 */
export default function CopyButton({ value, testId, labels, describedBy, variant = "outlined", className = "", iconOnly = false, onCopied }) {
  const { copy, copied, failed } = useCopied();

  return (
    <>
      <Button
        type="button"
        variant={variant}
        size="sm"
        onClick={() => { copy(value).then((ok) => { if (ok) onCopied?.(); }); }}
        aria-describedby={describedBy}
        data-testid={`${testId}-copy`}
        className={className}
      >
        {/* `iconOnly`: the words stay as the button's name, unseen. */}
        <CopyLabel
          copied={copied}
          label={iconOnly ? <span className="sr-only">{labels.copy}</span> : labels.copy}
          copiedLabel={iconOnly ? <span className="sr-only">{labels.copied}</span> : labels.copied}
        />
      </Button>
      {/* Announced on change; the button's own name changes too, but a
          name change is not read out by every screen reader. */}
      <span className="sr-only" aria-live="polite">
        {copied ? labels.copied : ""}
      </span>
      {failed && <InlineMessage className={iconOnly ? "basis-full px-3 pb-2" : ""} data-testid={`${testId}-copy-failed`}>{labels.copyFailed}</InlineMessage>}
    </>
  );
}
