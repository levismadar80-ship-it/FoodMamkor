/**
 * MEH-2109 (ora phase 1) — /mcp is the docs page for a person and the MCP
 * server for an agent. ora's scan of 07/12 failed "MCP server / manifest":
 * "/mcp serves an HTML page, not an MCP endpoint".
 *
 * Behaviour at the middleware boundary: which requests are rewritten to
 * /api/mcp, with what headers. DISCRIMINATION: before this change no request
 * to /mcp was rewritten, so the POST and Accept-JSON cases fail; the browser
 * GET and the other-path cases are the controls that stop "rewrite every /mcp"
 * or "rewrite every POST" from passing.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next-intl/middleware", () => ({
  default: () => () => ({ headers: new Headers(), __intl: true }),
}));

const rewrite = vi.fn((url, init) => ({ __rewrite: true, url: String(url), init }));
vi.mock("next/server", () => ({
  NextResponse: { rewrite: (url, init) => rewrite(url, init), next: (init) => ({ __next: true, init }) },
}));
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn() }));

const SECRET = "f".repeat(64);

function req(pathname, { method = "GET", headers = {} } = {}) {
  return {
    method,
    url: `https://mehamakor.co.il${pathname}`,
    nextUrl: { pathname },
    headers: new Headers(headers),
  };
}

async function load(secret) {
  vi.resetModules();
  if (secret === undefined) delete process.env.EDGE_PROXY_SECRET;
  else process.env.EDGE_PROXY_SECRET = secret;
  return import("@/middleware");
}

const MCP_ACCEPT = { accept: "application/json, text/event-stream", "content-type": "application/json" };
const BROWSER_ACCEPT = { accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" };

describe("MEH-2109 /mcp for agents", () => {
  beforeEach(() => rewrite.mockClear());

  it.each([
    ["POST with MCP headers", req("/mcp", { method: "POST", headers: MCP_ACCEPT }), true],
    ["POST with no Accept", req("/mcp", { method: "POST" }), true],
    ["OPTIONS preflight", req("/mcp", { method: "OPTIONS" }), true],
    ["HEAD with MCP headers", req("/mcp", { method: "HEAD", headers: MCP_ACCEPT }), false],
    ["GET asking for an event stream", req("/mcp", { headers: { accept: "text/event-stream" } }), true],
    ["GET asking for JSON", req("/mcp", { headers: { accept: "application/json" } }), true],
    ["a browser GET", req("/mcp", { headers: BROWSER_ACCEPT }), false],
    ["a GET with no Accept", req("/mcp"), false],
    ["POST to another page", req("/about", { method: "POST", headers: MCP_ACCEPT }), false],
    ["POST to /he/mcp", req("/he/mcp", { method: "POST", headers: MCP_ACCEPT }), false],
  ])("%s → agent: %s", async (_label, request, expected) => {
    const mod = await load(undefined);
    expect(mod.isAgentMcpRequest(request)).toBe(expected);
  });

  it("rewrites an agent's POST /mcp to /api/mcp, stamping the visitor IP", async () => {
    const mod = await load(SECRET);
    const res = await mod.default(
      req("/mcp", { method: "POST", headers: { ...MCP_ACCEPT, "x-real-ip": "203.0.113.9", "x-edge-secret": "spoof" } }),
    );
    expect(res.url).toBe("https://mehamakor.co.il/api/mcp");
    const sent = res.init.request.headers;
    expect(sent.get("x-edge-secret")).toBe(SECRET);
    expect(sent.get("x-edge-client-ip")).toBe("203.0.113.9");
  });

  it("without the secret, rewrites with the request untouched", async () => {
    const mod = await load(undefined);
    const res = await mod.default(req("/mcp", { method: "POST", headers: MCP_ACCEPT }));
    expect(res.url).toBe("https://mehamakor.co.il/api/mcp");
    expect(res.init).toBeUndefined();
  });

  it("leaves a browser's /mcp to the page", async () => {
    const mod = await load(SECRET);
    await mod.default(req("/mcp", { headers: BROWSER_ACCEPT }));
    expect(rewrite.mock.calls.some(([url]) => String(url).endsWith("/api/mcp"))).toBe(false);
  });
});
