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
 *           Claude has a link that opens its "add custom connector" window
 *           with the name and the address filled in (PREFILL_LINK in
 *           lib/ai-assistants.js; claude.com/docs/connectors/building/
 *           directory-vs-custom, checked 1/1/2027). ChatGPT publishes none
 *           (checked 21/12/2026), so its button copies the address and opens
 *           its connectors screen (Sapir 21/12), one button per assistant that
 *           has a screen there: CONNECTORS_SCREEN.
 * Does NOT: hold the address (app/[locale]/mcp/page.js passes it) or the words
 *           (the page passes them, from `mcp_docs.install`).
 * Related:  app/[locale]/mcp/page.js (the editor buttons), components/mcp/McpGuide.jsx
 *           (OpenAssistant), components/mcp/ServerUrl.jsx,
 *           __tests__/McpInstallLinks.test.jsx.
 * History:  MEH-3200 (Sapir 12/12/2026: «a link that makes it really easy»).
 */
import ExternalLink from "@/components/ui/ExternalLink";
import { buttonLook } from "@/components/ui/Button";
import { copyText } from "@/lib/clipboard";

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

// Each label sits in one <span>: «הוספה ל-» and the <bdi> around the English
// name are two text runs, and as direct children of the inline-flex button
// each became a flex item with gap-2 between them (22/12 screenshot).
/** @param {{ children: import("react").ReactNode, newWindow?: string }} props */
const Label = ({ children, newWindow }) => (
  <>
    <span>{children}</span>
    {/* The comma leads, so no engine's whitespace trimming glues the hint to
        the label in the accessible name. */}
    {newWindow && <span className="sr-only">, {newWindow}</span>}
  </>
);

/**
 * «פתיחה ב-Claude»: copies the address and opens the assistant's screen.
 * @param {{ name: string, href: string, url: string, label: import("react").ReactNode, newWindow: string }} props
 */
export function OpenAssistant({ name, href, url, label, newWindow }) {
  return (
    <ExternalLink
      href={href}
      newTab
      hint={false} // Label says it
      className={`${buttonLook("primary", "md")} w-full sm:w-auto gap-2 mb-3`}
      data-testid={`mcp-open-${name.toLowerCase()}`}
      // copyText never throws and starts the write in this tick, so the click
      // keeps its user activation and the tab always opens.
      onClick={() => {
        copyText(url);
      }}
    >
      <Label newWindow={newWindow}>{label}</Label>
    </ExternalLink>
  );
}

/**
 * @param {{
 *   url: string,
 *   labels: { cursor: import("react").ReactNode, vscode: import("react").ReactNode, note: import("react").ReactNode, newWindow: string },
 *   className?: string,
 * }} props
 */
export default function InstallLinks({ url, labels, className = "" }) {
  const look = `${buttonLook("outlined", "sm")} gap-2`;
  return (
    <div className={className} data-testid="mcp-install">
      <div className="flex flex-wrap gap-2">
        <ExternalLink href={cursorInstallHref(SERVER_NAME, url)} className={look} data-testid="mcp-install-cursor">
          <Label>{labels.cursor}</Label>
        </ExternalLink>
        <ExternalLink href={vscodeInstallHref(SERVER_NAME, url)} newTab hint={false} className={look} data-testid="mcp-install-vscode">
          <Label newWindow={labels.newWindow}>{labels.vscode}</Label>
        </ExternalLink>
      </div>
      <p className="mt-2 text-sm text-fg-muted">{labels.note}</p>
    </div>
  );
}
