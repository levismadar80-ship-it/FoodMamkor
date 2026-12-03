// @ts-check
/**
 * Module:   WebMcpTools
 * Purpose:  MEH-2109 — offers the site's search to an AI agent running in the
 *           visitor's browser (WebMCP): one read-only tool, search_businesses,
 *           that answers through the public MCP server (/api/mcp) — the same
 *           tool an assistant gets from the server, so there is one answer.
 * Touches:  POST /api/mcp only when an agent calls the tool.
 * Does NOT: render anything, run in a browser without WebMCP (no
 *           document.modelContext / navigator.modelContext → nothing happens),
 *           or expose any write. The tool's schema lives in the backend
 *           (backend/app/services/mcp_protocol.py); this file mirrors it.
 * Related:  docs/MCP.md · https://webmachinelearning.github.io/webmcp/
 */
"use client";

import { useEffect } from "react";

export const WEBMCP_TOOL = {
  name: "search_businesses",
  description:
    "Find approved local food businesses in Israel on Mehamakor. All filters are optional. " +
    "Returns at most 20, each with its page URL. Text is Hebrew.",
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string", description: "Free text in Hebrew, e.g. sourdough bread or cheese." },
      category: { type: "string", description: "A category name in Hebrew." },
      city: { type: "string", description: "Hebrew city name." },
      region: { type: "string", description: "Hebrew region word (north, Sharon, Negev, Gush Dan)." },
      kosher: { type: "boolean", description: "Only businesses with a kashrut certificate." },
      limit: { type: "integer", minimum: 1, maximum: 20 },
    },
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true },
};

/** @param {Record<string, unknown>} args */
export async function callSearch(args) {
  const res = await fetch("/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: WEBMCP_TOOL.name, arguments: args ?? {} },
    }),
  });
  const reply = await res.json().catch(() => null);
  if (!res.ok || !reply?.result) {
    const message = reply?.error?.message ?? `HTTP ${res.status}`;
    return { content: [{ type: "text", text: message }], isError: true };
  }
  return reply.result;
}

/** The WebMCP entry point: the current name first, the early-preview one second. */
function modelContext() {
  const g = /** @type {any} */ (globalThis);
  return g.document?.modelContext ?? g.navigator?.modelContext ?? null;
}

export default function WebMcpTools() {
  useEffect(() => {
    const context = modelContext();
    if (typeof context?.registerTool !== "function") return undefined;
    const controller = new AbortController();
    let handle = null;
    try {
      handle = context.registerTool(
        { ...WEBMCP_TOOL, execute: callSearch },
        { signal: controller.signal },
      );
    } catch {
      // An agent API in flux must never break the page.
      return undefined;
    }
    return () => {
      controller.abort();
      handle?.unregister?.();
    };
  }, []);
  return null;
}
