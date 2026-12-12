// @ts-check
/**
 * Module:   ServerUrl
 * Purpose:  An MCP server's address on the /mcp docs page, in a box that
 *           selects whole on tap, and that wraps on a phone only before a
 *           "/" of the path, never inside a word.
 *           In the box's corner, the code-block copy icon (ui/CopyButton
 *           `icon`): ✓ «הועתק» for two seconds after a tap.
 * Does NOT: hold the addresses (app/[locale]/mcp/page.js builds them) or the
 *           button's words (the page passes them).
 * Related:  app/[locale]/mcp/page.js (the one caller), components/ui/CopyButton.jsx;
 *           __tests__/McpServerUrl.test.jsx.
 * History:  MEH-2109 (11/12/2026: `break-all` split «owner» into «owne» / «r»
 *           at 390 px; the break opportunities are now explicit <wbr>. Same
 *           day, Sapir: a copy button, since the address is only ever pasted) ·
 *           MEH-3200 (Sapir 12/12: «the industry-standard copy button» — the
 *           text button under the box became the icon in its corner).
 */
import { Fragment } from "react";
import CopyButton from "@/components/ui/CopyButton";

/**
 * The address cut before each "/" of its path: the scheme and the host stay
 * one piece. "https://a.b/api/mcp" → ["https://a.b", "/api", "/mcp"].
 * @param {string} url
 * @returns {string[]}
 */
export function urlParts(url) {
  const hostEnd = url.indexOf("/", url.indexOf("//") + 2);
  if (hostEnd === -1) return [url];
  return [url.slice(0, hostEnd), ...url.slice(hostEnd).split(/(?=\/)/)];
}

/**
 * @param {{
 *   url: string,
 *   testId: string,
 *   copyLabels: { copy: string, copied: string, copyFailed: string },
 *   className?: string,
 * }} props
 */
export default function ServerUrl({ url, testId, copyLabels, className = "" }) {
  const parts = urlParts(url);
  return (
    <div className={`relative ${className}`}>
      <p
        id={testId}
        dir="ltr"
        // pe-12: room for the copy icon, so the address never runs under it.
        className="font-mono text-sm sm:text-base bg-background-alt border border-border rounded-md ps-4 pe-12 py-3 break-words select-all"
        data-testid={testId}
      >
        {parts.map((part, i) => (
          // nowrap: the browser may also break after a "/" (UAX #14), which
          // would start a line with «owner»; the only breaks left are the
          // <wbr>, which sit outside the nowrap pieces (inside, they'd be void).
          <Fragment key={`${i}-${part}`}>
            {i > 0 && <wbr />}
            <span className="whitespace-nowrap">{part}</span>
          </Fragment>
        ))}
      </p>
      {/* The icon sits where the LTR address ends: its right corner. On this
          RTL page that is the inline-START (`start-1`), the side the box's
          LTR `pe-12` keeps free. Its own background hides the end of the
          address under «הועתק» for the two seconds it shows. */}
      <CopyButton
        value={url}
        testId={testId}
        labels={copyLabels}
        describedBy={testId}
        icon
        className="absolute top-1 start-1 bg-background-alt"
      />
    </div>
  );
}
