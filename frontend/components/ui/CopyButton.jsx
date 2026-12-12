"use client";
// @ts-check
/**
 * Module:   CopyButton
 * Purpose:  The one «העתקה» button: copies a fixed text through
 *           lib/clipboard.js, reads «הועתק» for two seconds, and says how to
 *           copy by hand when the copy fails. A screen reader hears which
 *           text it copies through `describedBy` (the id of the box that
 *           shows it), since a page can hold several of them.
 *           `icon`: the code-block form (GitHub, MDN, every docs site): a
 *           copy icon only, named «העתקה» for a screen reader, that turns
 *           into ✓ «הועתק» for two seconds. It sits in the corner of the box
 *           that shows the text; the caller places it.
 * Does NOT: hold copy (the caller passes its translated labels), or show the
 *           text it copies (the caller's box does).
 * Related:  lib/clipboard.js (the site's one copy helper; called straight
 *           from the tap, no await before it), components/mcp/ServerUrl.jsx
 *           (first caller). The same copied / copy-failed state is still
 *           hand-written in components/admin/AdminLinkPanel.jsx,
 *           components/producer/VanityLinkCard.jsx and two owner panels;
 *           they move here as they are next touched.
 * History:  MEH-2109 (Sapir 11/12/2026, a copy button under each MCP server
 *           address on /mcp) · MEH-3200 (Sapir 12/12: «the industry-standard
 *           copy button» → the `icon` form, in the corner of the address box).
 */
import { useEffect, useRef, useState } from "react";
import { copyOrThrow } from "@/lib/clipboard";
import { Check, Copy } from "@phosphor-icons/react";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import InlineMessage from "@/components/ui/InlineMessage";

export const COPIED_MS = 2000;

/**
 * Copied / failed state for one text: «הועתק» for COPIED_MS after a copy.
 * @param {string} value
 */
function useCopy(value) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const timer = useRef(/** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined));
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = () => {
    clearTimeout(timer.current);
    copyOrThrow(value)
      .then(() => {
        setFailed(false);
        setCopied(true);
        timer.current = setTimeout(() => setCopied(false), COPIED_MS);
      })
      .catch(() => {
        setCopied(false);
        setFailed(true);
      });
  };
  return { copied, failed, copy };
}

/**
 * @param {{
 *   value: string,
 *   testId: string,
 *   labels: { copy: string, copied: string, copyFailed: string },
 *   describedBy?: string,
 *   variant?: string,
 *   icon?: boolean,
 *   className?: string,
 * }} props
 */
export default function CopyButton({
  value,
  testId,
  labels,
  describedBy,
  variant = "outlined",
  icon = false,
  className = "",
}) {
  const { copied, failed, copy } = useCopy(value);

  const control = icon ? (
    <CopyIconButton
      copied={copied}
      labels={labels}
      onClick={copy}
      describedBy={describedBy}
      testId={testId}
      className={className}
    />
  ) : (
    <Button
      type="button"
      variant={variant}
      size="sm"
      onClick={copy}
      aria-describedby={describedBy}
      data-testid={`${testId}-copy`}
      className={className}
    >
      {copied ? labels.copied : labels.copy}
    </Button>
  );

  return (
    <>
      {control}
      {/* Announced on change; the button's own name changes too, but a
          name change is not read out by every screen reader. */}
      <span className="sr-only" aria-live="polite">
        {copied ? labels.copied : ""}
      </span>
      {failed && <InlineMessage data-testid={`${testId}-copy-failed`}>{labels.copyFailed}</InlineMessage>}
    </>
  );
}

/**
 * The `icon` form: the copy icon, or ✓ «הועתק» while `copied`. Its name is
 * the label (`IconButton`'s aria-label), since the icon has no words.
 * @param {{
 *   copied: boolean,
 *   labels: { copy: string, copied: string },
 *   onClick: () => void,
 *   describedBy?: string,
 *   testId: string,
 *   className: string,
 * }} props
 */
function CopyIconButton({ copied, labels, onClick, describedBy, testId, className }) {
  const tone = copied ? "text-primary-dark" : "text-fg-muted hover:text-text hover:bg-background";
  return (
    <IconButton
      label={copied ? labels.copied : labels.copy}
      onClick={onClick}
      aria-describedby={describedBy}
      data-testid={`${testId}-copy`}
      data-copied={copied ? "true" : undefined}
      className={`inline-flex shrink-0 items-center justify-center gap-1 h-9 min-w-9 px-2 rounded-md text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${tone} ${className}`}
    >
      {copied ? (
        <>
          <Check size={18} weight="bold" aria-hidden="true" />
          <span>{labels.copied}</span>
        </>
      ) : (
        <Copy size={18} aria-hidden="true" />
      )}
    </IconButton>
  );
}
