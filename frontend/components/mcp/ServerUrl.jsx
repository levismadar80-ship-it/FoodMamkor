// @ts-check
/**
 * Module:   ServerUrl
 * Purpose:  An MCP server's address on the /mcp docs page, in a box that
 *           selects whole on tap, and that wraps on a phone only before a
 *           "/" of the path, never inside a word.
 *           At the end of the same box, a copy icon (ui/CopyButton
 *           `iconOnly`): a button of its own row cost the step a line on a
 *           phone (design review 24/12).
 * Does NOT: hold the addresses (app/[locale]/mcp/page.js builds them) or the
 *           button's words (the page passes them).
 * Related:  app/[locale]/mcp/page.js (the one caller), components/ui/CopyButton.jsx;
 *           __tests__/McpServerUrl.test.jsx.
 * History:  MEH-2109 (11/12/2026: `break-all` split «owner» into «owne» / «r»
 *           at 390 px; the break opportunities are now explicit <wbr>. Same
 *           day, Sapir: a copy button, since the address is only ever pasted).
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
    <div className={`flex flex-wrap items-center bg-background-alt border border-border rounded-md ${className}`}>
      <p
        id={testId}
        dir="ltr"
        className="grow basis-0 min-w-0 max-w-none font-mono text-sm sm:text-base px-4 py-3 break-words select-all"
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
      <CopyButton value={url} testId={testId} labels={copyLabels} describedBy={testId} variant="ghost" iconOnly className="shrink-0 me-1 min-w-touch" />
    </div>
  );
}
