// @ts-check
// MEH-3200: a client module, because buttonLook() lives in the client
// ui/Button module and a server component may not call it (the /he/mcp
// prerender failed on #6542).
"use client";
/**
 * Module:   InstallLinks
 * Purpose:  «הוספה ל-Cursor» / «הוספה ל-VS Code» on the /mcp docs page: one
 *           tap opens the editor with the public server filled in, and the
 *           editor asks to confirm before it adds anything.
 *           Only clients whose own docs publish an install link are here
 *           (checked 12/12/2026):
 *           - Cursor (its docs now live under the «Grok Build» name, the
 *             scheme is unchanged): docs.grok.com/build/agents-window/mcp/install-links
 *             `cursor://anysphere.cursor-deeplink/mcp/install?name=$NAME&config=$BASE64_ENCODED_CONFIG`,
 *             config = base64(JSON.stringify(server object)), the name apart.
 *             A remote server's object is `{ url }` (same docs, «mcp»).
 *           - VS Code: code.visualstudio.com/api/extension-guides/ai/mcp
 *             `vscode:mcp/install?${encodeURIComponent(JSON.stringify(obj))}`
 *             with obj = { name, type: "http", url }, wrapped for a web page
 *             in the docs' HTTPS redirect `https://vscode.dev/redirect?url=…`
 *             (a page can't tell whether VS Code is installed; the redirect
 *             page says what to do when it isn't).
 *           Claude and ChatGPT publish no such link; they keep the pasted URL.
 * Does NOT: hold the address (app/[locale]/mcp/page.js passes it) or the words
 *           (the page passes them, from `mcp_docs.install`).
 * Related:  app/[locale]/mcp/page.js (the one caller), components/mcp/ServerUrl.jsx,
 *           __tests__/McpInstallLinks.test.jsx.
 * History:  MEH-3200 (Sapir 12/12/2026: «a link that makes it really easy»).
 */
import ExternalLink from "@/components/ui/ExternalLink";
import { buttonLook } from "@/components/ui/Button";

/** The server's name in the editor's MCP list. */
export const SERVER_NAME = "mehamakor";

/**
 * @param {string} name
 * @param {string} url
 */
export function cursorInstallHref(name, url) {
  const config = btoa(JSON.stringify({ url }));
  return `cursor://anysphere.cursor-deeplink/mcp/install?name=${encodeURIComponent(name)}&config=${encodeURIComponent(config)}`;
}

/**
 * @param {string} name
 * @param {string} url
 */
export function vscodeInstallHref(name, url) {
  const link = `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name, type: "http", url }))}`;
  return `https://vscode.dev/redirect?url=${encodeURIComponent(link)}`;
}

/**
 * @param {{
 *   url: string,
 *   labels: { title: import("react").ReactNode, cursor: import("react").ReactNode, vscode: import("react").ReactNode, note: import("react").ReactNode, newWindow: string },
 *   className?: string,
 * }} props
 */
export default function InstallLinks({ url, labels, className = "" }) {
  const look = `${buttonLook("outlined", "sm")} gap-2`;
  return (
    <div className={className} data-testid="mcp-install">
      <p className="mb-2 font-medium">{labels.title}</p>
      <div className="flex flex-wrap gap-2">
        <ExternalLink href={cursorInstallHref(SERVER_NAME, url)} className={look} data-testid="mcp-install-cursor">
          {labels.cursor}
        </ExternalLink>
        <ExternalLink
          href={vscodeInstallHref(SERVER_NAME, url)}
          newTab
          className={look}
          data-testid="mcp-install-vscode"
        >
          {labels.vscode}
          {/* The comma leads, so no engine's whitespace trimming glues the hint
              to the label in the accessible name. */}
          <span className="sr-only">, {labels.newWindow}</span>
        </ExternalLink>
      </div>
      <p className="mt-2 text-sm text-fg-muted">{labels.note}</p>
    </div>
  );
}
