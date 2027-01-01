// @ts-check
/**
 * Module:   url-parts
 * Purpose:  A web address cut where a line may break: before each "/" of its
 *           path, never inside a word.
 * Does NOT: render anything (components/mcp/ServerUrl.jsx, ui/CopyLine.jsx do).
 * Related:  components/mcp/ServerUrl.jsx, components/ui/CopyLine.jsx,
 *           __tests__/McpServerUrl.test.jsx.
 * History:  Moved out of components/mcp/ServerUrl.jsx (MEH-4467): ui/CopyLine
 *           needed it, and a ui/ part imports no feature component.
 */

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
