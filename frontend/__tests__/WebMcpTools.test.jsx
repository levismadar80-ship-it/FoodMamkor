/**
 * MEH-2109: the WebMCP tool. Registered only where the browser offers
 * modelContext, read-only, unregistered on unmount, and its call goes to the
 * public MCP server and hands back the server's own tool result.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render } from "@testing-library/react";
import WebMcpTools, { WEBMCP_TOOL, callSearch } from "@/components/WebMcpTools";

afterEach(() => {
  delete document.modelContext;
  delete navigator.modelContext;
  vi.unstubAllGlobals();
});

describe("WebMcpTools (MEH-2109)", () => {
  it("registers one read-only tool on document.modelContext and aborts it on unmount", () => {
    const registerTool = vi.fn();
    document.modelContext = { registerTool };
    const { unmount } = render(<WebMcpTools />);
    expect(registerTool).toHaveBeenCalledTimes(1);
    const [tool, options] = registerTool.mock.calls[0];
    expect(tool.name).toBe("search_businesses");
    expect(tool.annotations).toEqual({ readOnlyHint: true, untrustedContentHint: true });
    expect(typeof tool.execute).toBe("function");
    expect(options.signal.aborted).toBe(false);
    unmount();
    expect(options.signal.aborted).toBe(true);
  });

  it("falls back to navigator.modelContext, and a rejected registration stays quiet", async () => {
    navigator.modelContext = { registerTool: vi.fn(() => Promise.reject(new Error("dup"))) };
    const { unmount } = render(<WebMcpTools />);
    expect(navigator.modelContext.registerTool).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    unmount();
  });

  it("does nothing, and does not throw, in a browser without WebMCP or when register throws", () => {
    expect(() => render(<WebMcpTools />)).not.toThrow();
    document.modelContext = { registerTool: () => { throw new Error("spec moved"); } };
    expect(() => render(<WebMcpTools />)).not.toThrow();
  });

  it("execute posts a tools/call to /api/mcp and returns the server's JSON text", async () => {
    const result = { content: [{ type: "text", text: '{"total":0}' }], isError: false };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result })));
    vi.stubGlobal("fetch", fetchMock);
    await expect(callSearch({ query: "גבינות" })).resolves.toBe('{"total":0}');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/mcp");
    const body = JSON.parse(init.body);
    expect(body.method).toBe("tools/call");
    expect(body.params).toEqual({ name: WEBMCP_TOOL.name, arguments: { query: "גבינות" } });
  });

  it("execute throws on a tool error, a server error or a network status", async () => {
    const toolError = { content: [{ type: "text", text: "Unknown category" }], isError: true };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: toolError }))));
    await expect(callSearch({ category: "x" })).rejects.toThrow("Unknown category");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("busy", { status: 429 })));
    await expect(callSearch({})).rejects.toThrow("HTTP 429");
  });
});
