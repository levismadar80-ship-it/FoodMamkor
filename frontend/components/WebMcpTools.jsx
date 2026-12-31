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
 *           or expose any write. The tool's input schema is the
 *           backend's own (services/mcp_protocol.py), held by a pytest. The server's
 *           tool result is passed to the agent as is: the page never reads it,
 *           so rule 19 (Zod before consuming) has nothing to validate here.
 * Related:  docs/MCP.md · https://developer.chrome.com/docs/ai/webmcp/imperative-api
 *           (API shape checked 03/12/2026: document.modelContext, { signal },
 *           execute returns a string, annotations incl. untrustedContentHint)
 */
"use client";

import { useEffect } from "react";

// The tool definition is data shared with a backend test
// (tests/test_meh2109_agent_site.py), which holds its arguments to the
// server's own schema (and rewrites the file), so the two cannot drift.
// Every search filter is in it (MEH-4467), several KB on every page, while
// only a browser that offers WebMCP ever reads it: it is fetched there, after
// the page, and never in the first load (spec 60, MEH-4277).
const loadTool = () => import("@/lib/webmcp-search-tool.json").then((m) => m.default);

// The name the server knows the tool by; WebMcpTools.test.jsx holds it to the file.
export const WEBMCP_TOOL_NAME = "search_businesses";

/**
 * The tool's execute: one tools/call to the public MCP server. Chrome's WebMCP
 * docs return a string, so the answer is the server's JSON text; a failure
 * throws, which the browser reports to the agent as a failed call.
 * @param {Record<string, unknown>} args
 * @returns {Promise<string>}
 */
export async function callSearch(args) {
  const res = await fetch("/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: WEBMCP_TOOL_NAME, arguments: args ?? {} },
    }),
  });
  const reply = await res.json().catch(() => /* a body that is not JSON: the next lines throw with the HTTP status */ null);
  const text = reply?.result?.content?.[0]?.text;
  if (!res.ok || typeof text !== "string" || reply.result.isError) {
    throw new Error(text ?? reply?.error?.message ?? `HTTP ${res.status}`);
  }
  return text;
}

/** document.modelContext; navigator.modelContext is the name Chrome removed in 152. */
function modelContext() {
  const g = /** @type {any} */ (globalThis);
  return g.document?.modelContext ?? g.navigator?.modelContext ?? null;
}

export default function WebMcpTools() {
  useEffect(() => {
    const context = modelContext();
    if (typeof context?.registerTool !== "function") return undefined;
    const controller = new AbortController();
    loadTool().then((tool) => {
      if (controller.signal.aborted) return;
      try {
        // Unregistered by aborting the signal (Chrome 148+). registerTool returns
        // a promise from Chrome 151; an early build returns nothing.
        Promise.resolve(
          context.registerTool({ ...tool, execute: callSearch }, { signal: controller.signal }),
        ).catch(() => { /* an agent API in flux must never break the page */ });
      } catch {
        // An agent API in flux must never break the page.
      }
    }, () => {});
    return () => controller.abort();
  }, []);
  return null;
}
