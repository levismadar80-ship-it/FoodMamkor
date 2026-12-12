// @ts-check
/**
 * MEH-2109 — what an AI agent finds on the home page without guessing: the
 * Markdown twins of /llms.txt, the Link header, the API catalog, the ARD line
 * in robots.txt. The routes run for real (catalog walk mocked); the Link
 * header is data (lib/agent-links.cjs) that middleware.js appends,
 * checked here for every target being served.
 */
import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

vi.mock("@/lib/all-producers", () => ({ fetchAllProducers: async () => [{ id: "1", slug: "a", name: "A" }] }));

import { GET as llmsTxt } from "@/app/llms.txt/route";
import { GET as indexMd } from "@/app/index.md/route";
import { GET as llmsMd } from "@/app/llms.md/route";
import { HOME_PATHS, AGENT_LINKS, API_CATALOG_TYPE } from "@/lib/agent-links.cjs";

const ROOT = path.resolve(__dirname, "..");
/** Where a site path is served from: a file in public/, or a route under app/. */
const served = (p) =>
  fs.existsSync(path.join(ROOT, "public", p)) || fs.existsSync(path.join(ROOT, "app", p, "route.js")) ||
  fs.existsSync(path.join(ROOT, "app", p.replace(/\.xml$/, ".js")));

describe("Markdown twins of /llms.txt", () => {
  it.each([["/index.md", indexMd], ["/llms.md", llmsMd]])("%s: same text, served as Markdown", async (_p, GET) => {
    const [md, txt] = await Promise.all([GET(), llmsTxt()]);
    expect(md.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    // MEH-2109: the Markdown copy is kept out of search; /llms.txt is not.
    expect(md.headers.get("x-robots-tag")).toBe("noindex");
    expect(txt.headers.get("x-robots-tag")).toBeNull();
    const body = await md.text();
    expect(body).toBe(await txt.text());
    expect(body.startsWith("# ")).toBe(true);
  });
});

describe("Link header on the home page", () => {
  it("advertises only targets this app really serves, on / and both locales", () => {
    expect([...HOME_PATHS].sort()).toEqual(["/", "/en", "/he"]);
    const link = AGENT_LINKS;
    const targets = [...link.matchAll(/<([^>]+)>/g)].map((m) => m[1]);
    expect(targets).toContain("/index.md");
    expect(link).toContain('</index.md>; rel="alternate"; type="text/markdown"');
    for (const t of targets) expect(served(t), t).toBe(true);
  });
});

describe("API catalog (RFC 9727) and robots.txt", () => {
  it("api-catalog is a linkset whose service-desc is the MCP card, with the linkset type", () => {
    const doc = JSON.parse(fs.readFileSync(path.join(ROOT, "public/.well-known/api-catalog"), "utf8"));
    const entry = doc.linkset.find((e) => e.anchor === "https://mehamakor.co.il/api/mcp");
    expect(entry).toBeTruthy();
    const card = new URL(entry["service-desc"][0].href).pathname;
    expect(served(card)).toBe(true);
    expect(API_CATALOG_TYPE).toMatch(/^application\/linkset\+json; profile=/);
  });

  // MEH-2109 (ora phase 1): RFC 9727 §4.1 — the catalog's own entry comes
  // first and lists every API as an `item`; each API's description is served.
  it("api-catalog lists every API as an item in its first entry, each with a served description", () => {
    const doc = JSON.parse(fs.readFileSync(path.join(ROOT, "public/.well-known/api-catalog"), "utf8"));
    const [first, ...apis] = doc.linkset;
    expect(first.anchor).toBe("https://mehamakor.co.il/.well-known/api-catalog");
    expect(first.item.map((i) => i.href).sort()).toEqual(apis.map((a) => a.anchor).sort());
    for (const api of apis) expect(served(new URL(api["service-desc"][0].href).pathname), api.anchor).toBe(true);
  });

  it("robots.txt points agents at the ARD catalog, which exists", () => {
    const robots = fs.readFileSync(path.join(ROOT, "public/robots.txt"), "utf8");
    const [, url] = robots.match(/^Agentmap: (\S+)$/m) ?? [];
    expect(url).toBe("https://mehamakor.co.il/.well-known/ard.json");
    expect(served(new URL(url).pathname)).toBe(true);
  });
});
