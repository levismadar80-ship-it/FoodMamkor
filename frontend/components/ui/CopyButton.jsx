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
 *           (first caller). The same copied / copy-failed state is still
 *           hand-written in components/admin/AdminLinkPanel.jsx,
 *           components/producer/VanityLinkCard.jsx and two owner panels;
 *           they move here as they are next touched.
 * History:  MEH-2109 (Sapir 11/12/2026, a copy button under each MCP server
 *           address on /mcp).
 */
import { useEffect, useRef, useState } from "react";
import { copyOrThrow } from "@/lib/clipboard";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import CopyLabel from "@/components/ui/CopyLabel";

export const COPIED_MS = 2000;

/**
 * @param {{
 *   value: string,
 *   testId: string,
 *   labels: { copy: string, copied: string, copyFailed: string },
 *   describedBy?: string,
 *   variant?: string,
 *   className?: string,
 *   iconOnly?: boolean,
 * }} props
 */
export default function CopyButton({ value, testId, labels, describedBy, variant = "outlined", className = "", iconOnly = false }) {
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

  return (
    <>
      <Button
        type="button"
        variant={variant}
        size="sm"
        onClick={copy}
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
