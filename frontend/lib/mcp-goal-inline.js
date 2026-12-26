// @ts-check
/**
 * Module:   mcp-goal-inline
 * Purpose:  /mcp#customers and /mcp#business open their goal in the first
 *           paint. The server cannot see the hash, so an inline script writes
 *           the goal on <html> while the page is parsed, and a CSS rule shows
 *           that goal's parts until McpGuide takes over. Without it the page
 *           painted «search» and jumped (CLS 0.136–0.162 on a phone); CSS
 *           :target alone is set after the first paint.
 * Does NOT: change the pick after hydration (components/mcp/McpGuide.jsx).
 * Related:  lib/home-filter-gate-inline.js (the same pattern on the home page).
 * History:  Refs MEH-2827 (creation, 23/12/2026).
 */

/** @typedef {"search" | "order" | "manage"} Goal */

export const MCP_GOAL_ATTR = "data-mcp-goal-anchor";

/** The anchors other pages link to, and the goal each one opens. */
export const GOAL_OF_HASH = new Map(/** @type {[string, Goal][]} */ ([["#customers", "order"], ["#business", "manage"]]));

export const MCP_GOAL_SCRIPT = `(function(){var g=${JSON.stringify(Object.fromEntries(GOAL_OF_HASH))}[location.hash];if(g)document.documentElement.setAttribute("${MCP_GOAL_ATTR}",g)})();`;

export const MCP_GOAL_CSS = [...GOAL_OF_HASH.values()]
  .map((goal) => {
    const at = `[${MCP_GOAL_ATTR}="${goal}"] [data-mcp-guide="fresh"] [data-mcp-goal`;
    return `${at}]{display:none}${at}~="${goal}"]{display:revert}`;
  })
  .join("");
