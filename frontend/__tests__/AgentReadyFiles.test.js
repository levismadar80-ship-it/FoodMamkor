// @ts-check
/**
 * MEH-2109 (Ora scan 09/12): the files agents read must stay valid, or the
 * score drops with nothing red. Skills index digest = the file it names;
 * /auth.md names only endpoints the backend metadata serves; the Schema Feed
 * carries one FoodEstablishment per business; robots.txt names the schemamap.
 *
 * DISCRIMINATION: editing SKILL.md without regenerating index.json reds the
 * digest case (shown in the PR); a business with no name or slug is the
 * control that the feed filters instead of emitting a broken line.
 */
import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const CATALOG = [
  { id: "u1", slug: "honey-farm", name: "משק הדבש", description: "דבש", city: "תל אביב-יפו", categories: [] },
  { id: "u2", slug: null, name: "", city: "חיפה" },
];
vi.mock("@/lib/catalog-for-cache", () => ({ catalogForCache: async () => CATALOG }));

import { GET as authMd } from "@/app/auth.md/route";
import { GET as feedGet } from "@/app/schema-feed.jsonl/route";
import { GET as mapGet } from "@/app/schemamap.xml/route";

const PUBLIC = path.join(__dirname, "..", "public");

describe("agent skills discovery", () => {
  const index = JSON.parse(fs.readFileSync(path.join(PUBLIC, ".well-known/agent-skills/index.json"), "utf8"));

  it("uses the v0.2.0 schema and lists at least one skill-md", () => {
    expect(index.$schema).toBe("https://schemas.agentskills.io/discovery/0.2.0/schema.json");
    expect(index.skills.length).toBeGreaterThan(0);
  });

  it.each([["mehamakor"]])("%s: the digest is the sha256 of the file its url names", (name) => {
    const entry = index.skills.find((/** @type {any} */ s) => s.name === name);
    expect(entry.type).toBe("skill-md");
    const bytes = fs.readFileSync(path.join(PUBLIC, entry.url));
    expect(entry.digest).toBe(`sha256:${crypto.createHash("sha256").update(bytes).digest("hex")}`);
    const fm = bytes.toString("utf8").match(/^---\nname: (.+)\ndescription: (.+)\n---/);
    expect(fm?.[1]).toBe(name);
    expect(fm?.[2]).toBe(entry.description);
  });
});

describe("/auth.md", () => {
  it("is Markdown and names the OAuth endpoints and the five scopes", async () => {
    const res = authMd();
    const body = await res.text();
    expect(res.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(body).toContain("/.well-known/oauth-authorization-server");
    expect(body).toContain("/api/mcp/owner");
    expect(body).toContain("/api/mcp/customer");
    for (const s of ["business:read", "business:write", "orders:read", "orders:write", "signups:write"]) expect(body).toContain(`\`${s}\``);
    expect(body).toContain("S256");
  });
});

describe("Schema Feed", () => {
  it("has one schema.org FoodEstablishment per business with a page", async () => {
    const res = await feedGet();
    const lines = (await res.text()).trim().split("\n").map((l) => JSON.parse(l));
    expect(res.headers.get("content-type")).toBe("application/jsonl; charset=utf-8");
    expect(lines).toHaveLength(1);
    expect(lines[0]["@context"]).toBe("https://schema.org");
    expect(lines[0]["@type"]).toBe("FoodEstablishment");
    expect(lines[0].name).toBe("משק הדבש");
    expect(lines[0].url).toContain("/honey-farm");
  });

  it("the schemamap points at the feed with the schemafeed content type", async () => {
    const body = await (await mapGet()).text();
    expect(body).toContain("<loc>https://mehamakor.co.il/schema-feed.jsonl</loc>");
    expect(body).toContain("<sf:contentType>structuredData/schema.org</sf:contentType>");
  });

  it("robots.txt: every group that allows crawling says search yes, AI answers yes, training no (MEH-2109)", () => {
    const groups = fs
      .readFileSync(path.join(PUBLIC, "robots.txt"), "utf8")
      .split(/\n(?=User-agent:)/)
      .filter((group) => group.startsWith("User-agent:"));
    const allowing = groups.filter((group) => /^Allow: \/$/m.test(group));
    const blocking = groups.filter((group) => /^Disallow: \/$/m.test(group));
    expect(allowing.map((group) => group.split("\n")[0])).toEqual([
      "User-agent: *",
      "User-agent: OAI-SearchBot",
      "User-agent: ChatGPT-User",
      "User-agent: Claude-SearchBot",
      "User-agent: Claude-User",
      "User-agent: PerplexityBot",
    ]);
    for (const group of allowing) {
      expect(group.match(/^Content-Signal: .*$/gm)).toEqual(["Content-Signal: search=yes, ai-input=yes, ai-train=no"]);
    }
    expect(blocking.length).toBeGreaterThan(0);
    for (const group of blocking) expect(group).not.toMatch(/Content-Signal/);
  });

  it("robots.txt names the schemamap", () => {
    expect(fs.readFileSync(path.join(PUBLIC, "robots.txt"), "utf8")).toMatch(/^Schemamap: https:\/\/mehamakor\.co\.il\/schemamap\.xml$/m);
  });
});

describe("Schema Feed when the catalog API is down", () => {
  it("answers 503 instead of an empty feed", async () => {
    const real = await import("@/lib/catalog-for-cache");
    vi.spyOn(real, "catalogForCache").mockResolvedValueOnce(null);
    const res = await feedGet();
    expect(res.status).toBe(503);
  });
});

describe("MCP Registry domain proof (MEH-2109)", () => {
  // The registry reads this file to let il.co.mehamakor/* be published; the
  // name in server.json and the card must be in that namespace.
  it("holds one Ed25519 public-key line, and the entry names the domain namespace", () => {
    const proof = fs.readFileSync(path.join(PUBLIC, ".well-known/mcp-registry-auth"), "utf8").trim();
    expect(proof).toMatch(/^v=MCPv1; k=ed25519; p=[A-Za-z0-9+/]{43}=$/);
    const card = JSON.parse(fs.readFileSync(path.join(PUBLIC, ".well-known/mcp/server-card.json"), "utf8"));
    const entry = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "docs/mcp/server.json"), "utf8"));
    expect(card.name).toBe("il.co.mehamakor/mehamakor");
    expect(entry.name).toBe(card.name);
  });
});

describe("/mcp.md text from messages (MEH-2109)", () => {
  it("leaves no angle bracket from a nested tag, and keeps <code> as backticks", async () => {
    const { buildMcpMd } = await import("@/lib/agent-twins");
    const md = buildMcpMd(
      { heading: "H", date_label: "D", sections: { intro: { title: "T", body: "a <scr<b>ipt>x</script> <code>tools/list</code> 3 < 4 and 5 > 2" } } },
      "he",
    );
    expect(md).not.toMatch(/[<>]/);
    expect(md).toContain("`tools/list`");
    // A comparison is not a tag: its words stay.
    expect(md).toContain("3  4 and 5  2");
  });

  it("asks to sign in only where the account is needed, and links the screen the steps name", async () => {
    const { buildMcpMd } = await import("@/lib/agent-twins");
    const { default: he } = await import("@/messages/he.json");
    const md = buildMcpMd(he.mcp_docs, "he");
    const signIn = he.mcp_docs.sections.connect.sign_in;
    const withSignIn = md.split("\n## ").filter((part) => part.includes(signIn));
    expect(withSignIn.map((part) => part.split("\n")[0])).toEqual([
      he.mcp_docs.sections.customers.title,
      he.mcp_docs.sections.business.title,
    ]);
    expect(md).toContain("- Claude (https://claude.ai/customize/connectors): ");
  });
});
