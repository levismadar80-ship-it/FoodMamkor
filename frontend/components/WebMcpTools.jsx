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
 *           or expose any write. The tool's schema is a subset of the
 *           backend's (services/mcp_protocol.py), held by a pytest. The server's
 *           tool result is passed to the agent as is: the page never reads it,
 *           so rule 19 (Zod before consuming) has nothing to validate here.
 * Related:  docs/MCP.md · https://webmachinelearning.github.io/webmcp/
 */
"use client";

import { useEffect } from "react";
import SEARCH_TOOL from "@/lib/webmcp-search-tool.json";

// The tool definition is data shared with a backend test
// (tests/test_meh2109_agent_site.py), which checks every argument here against
// the server's own schema, so the two cannot drift.
export const WEBMCP_TOOL = SEARCH_TOOL;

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
