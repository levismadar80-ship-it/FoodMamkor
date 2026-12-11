// @ts-check
/**
 * Module:   ServerUrl
 * Purpose:  An MCP server's address on the /mcp docs page, in a box that
 *           selects whole on tap, and that wraps on a phone only before a
 *           "/" of the path, never inside a word.
 *           Under it, «העתקה» (CopyUrlButton), at the start of the line in
 *           the page's direction.
 * Does NOT: hold the addresses (app/[locale]/mcp/page.js builds them) or the
 *           button's words (the page passes them).
 * Related:  app/[locale]/mcp/page.js (the one caller), components/mcp/CopyUrlButton.jsx;
 *           __tests__/McpServerUrl.test.jsx.
 * History:  MEH-2109 (11/12/2026: `break-all` split «owner» into «owne» / «r»
 *           at 390 px; the break opportunities are now explicit <wbr>. Same
 *           day, Sapir: a copy button, since the address is only ever pasted).
 */
import CopyUrlButton from "@/components/mcp/CopyUrlButton";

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
    <div className={`flex flex-col gap-2 ${className}`}>
      <p
        dir="ltr"
        className="font-mono text-sm sm:text-base bg-background-alt border border-border rounded-md px-4 py-3 break-words select-all"
        data-testid={testId}
      >
        {parts.map((part, i) => (
          <span key={`${i}-${part}`}>
            {i > 0 && <wbr />}
            {part}
          </span>
        ))}
      </p>
      <CopyUrlButton url={url} testId={testId} labels={copyLabels} />
    </div>
  );
}
