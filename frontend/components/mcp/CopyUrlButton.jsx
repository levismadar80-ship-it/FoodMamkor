"use client";
// @ts-check
/**
 * Module:   CopyUrlButton
 * Purpose:  «העתקה» beside an MCP server address on /mcp. The address is
 *           pasted into Claude or ChatGPT, so copying it is the whole job; a
 *           tap reads «הועתק» for two seconds, and a failed copy says so
 *           under the box (the box itself still selects whole on tap).
 * Does NOT: hold copy (the server page passes its translated labels), or
 *           open the address (a browser shows only an error there).
 * Related:  components/mcp/ServerUrl.jsx (the one caller), lib/clipboard.js
 *           (the site's one copy helper), components/admin/AdminLinkPanel.jsx
 *           (the same copied / copy-failed pattern).
 * History:  MEH-2109 (Sapir 11/12/2026).
 */
import { useEffect, useRef, useState } from "react";
import { copyOrThrow } from "@/lib/clipboard";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";

/**
 * @param {{
 *   url: string,
 *   testId: string,
 *   labels: { copy: string, copied: string, copyFailed: string },
 * }} props
 */
export default function CopyUrlButton({ url, testId, labels }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const timer = useRef(/** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined));
  useEffect(() => () => clearTimeout(timer.current), []);

  // Straight from the tap, no await before it (lib/clipboard.js: Safari).
  const copy = () => {
    copyOrThrow(url)
      .then(() => {
        setFailed(false);
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 2000);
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
        variant="outlined"
        size="sm"
        onClick={copy}
        data-testid={`${testId}-copy`}
        className="self-start"
      >
        <span aria-live="polite">{copied ? labels.copied : labels.copy}</span>
      </Button>
      {failed && (
        <InlineMessage data-testid={`${testId}-copy-failed`}>
          {labels.copyFailed}
        </InlineMessage>
      )}
    </>
  );
}
