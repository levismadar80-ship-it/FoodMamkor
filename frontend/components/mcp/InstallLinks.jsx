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
 *           Claude and ChatGPT publish no such link (checked 21/12/2026:
 *           claude.com/docs/connectors/custom/add-unlisted, OpenAI's
 *           «developer mode» guide): a server is added only on their own
 *           connectors screen, by pasting its address. So their buttons copy
 *           the address and open that screen (Sapir 21/12, «להוסיף»), one
 *           per assistant in lib/ai-assistants (the site's one list) that has
 *           a screen there: CONNECTORS_SCREEN.
 * Does NOT: hold the address (app/[locale]/mcp/page.js passes it) or the words
 *           (the page passes them, from `mcp_docs.install`).
 * Related:  app/[locale]/mcp/page.js (the one caller), components/mcp/ServerUrl.jsx,
 *           __tests__/McpInstallLinks.test.jsx.
 * History:  MEH-3200 (Sapir 12/12/2026: «a link that makes it really easy»).
 */
import ExternalLink from "@/components/ui/ExternalLink";
import { buttonLook } from "@/components/ui/Button";
import { assistantsWithScreen } from "@/lib/ai-assistants";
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

/**
 * @param {{
 *   url: string,
 *   labels: { title: import("react").ReactNode, cursor: import("react").ReactNode, vscode: import("react").ReactNode, note: import("react").ReactNode, open: Record<string, import("react").ReactNode>, chatNote: import("react").ReactNode, newWindow: string },
 *   className?: string,
 * }} props
 */
export default function InstallLinks({ url, labels, className = "" }) {
  // Each label sits in one <span>: «הוספה ל-» and the <bdi> around the
  // English name are two text runs, and as direct children of the inline-flex
  // button each became a flex item with gap-2 between them (22/12 screenshot).
  const look = `${buttonLook("outlined", "sm")} gap-2`;
  return (
    <div className={className} data-testid="mcp-install">
      <p className="mb-2 font-medium">{labels.title}</p>
      <div className="flex flex-wrap gap-2">
        <ExternalLink href={cursorInstallHref(SERVER_NAME, url)} className={look} data-testid="mcp-install-cursor">
          <span>{labels.cursor}</span>
        </ExternalLink>
        <ExternalLink
          href={vscodeInstallHref(SERVER_NAME, url)}
          newTab
          className={look}
          data-testid="mcp-install-vscode"
        >
          <span>{labels.vscode}</span>
          {/* The comma leads, so no engine's whitespace trimming glues the hint
              to the label in the accessible name. */}
          <span className="sr-only">, {labels.newWindow}</span>
        </ExternalLink>
      </div>
      <p className="mt-2 text-sm text-fg-muted">{labels.note}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {assistantsWithScreen().map((a) => (
          <ExternalLink
            key={a.name}
            href={a.href}
            newTab
            className={look}
            data-testid={`mcp-open-${a.name.toLowerCase()}`}
            // copyText never throws and starts the write in this tick, so the
            // click keeps its user activation and the tab always opens.
            onClick={() => {
              copyText(url);
            }}
          >
            <span>{labels.open[a.name] ?? a.name}</span>
            <span className="sr-only">, {labels.newWindow}</span>
          </ExternalLink>
        ))}
      </div>
      <p className="mt-2 text-sm text-fg-muted">{labels.chatNote}</p>
    </div>
  );
}
