// @ts-check
/**
 * MEH-3953 — /llms.txt lists every approved business, one line each, so an
 * AI assistant finds a business page by name, city and what it sells.
 * Runs the real builder and the real route (the catalog walk is mocked).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const walk = vi.hoisted(() => ({ result: /** @type {any} */ (null), throws: false }));
vi.mock("@/lib/all-producers", () => ({
  fetchAllProducers: async () => {
    if (walk.throws) throw new Error("down");
    return walk.result;
  },
}));

import { buildLlmsTxt } from "@/lib/llms-txt";
import { GET } from "@/app/llms.txt/route";
import { SITE_URL } from "@/lib/env";

const tasty = { id: "65f7", slug: "tasty-v", name: "ליקה — מעדנייה טבעונית", city: "הוד השרון", short_description: "גבינות טבעוניות\nעל בסיס אגוזים" };

describe("buildLlmsTxt (MEH-3953)", () => {
  it("0 businesses → no businesses section, pages still there", () => {
    const txt = buildLlmsTxt([]);
    expect(txt).not.toContain("## בתי עסק");
    expect(txt).toContain("## עמודים");
    expect(txt).toContain("(https://mehamakor.co.il/api/mcp)"); // MEH-2109
    expect(buildLlmsTxt(null)).toBe(txt);
  });

  // MEH-4459: the food types follow the catalog, in both languages; with no
  // catalog the old hand list stands in.
  it("names the live top categories, not a fixed list", () => {
    const honey = { id: "1", slug: "h", name: "דבש א", categories: [{ slug: "honey" }] };
    const txt = buildLlmsTxt([honey]);
    expect(txt).toContain("בישראל: דבש ועוד.");
    expect(txt).toMatch(/a local business: honey and more,/);
    expect(txt).not.toContain("{types}");
    const offline = buildLlmsTxt(null);
    expect(offline).toContain("בישראל: מאפייה, מחלבה");
    expect(offline).not.toContain("{types}");
  });

  it("says when to use the site, after the pages and before the businesses (MEH-2109)", () => {
    const txt = buildLlmsTxt([tasty]);
    const at = (s) => txt.indexOf(s);
    expect(at("## מתי להשתמש במהמקור")).toBeGreaterThan(at("## עמודים"));
    expect(at("## בתי עסק")).toBeGreaterThan(at("## מתי להשתמש במהמקור"));
    expect(txt).toContain("`search_businesses`");
  });

  // MEH-3080 (11/12): /index.md (the home page's Markdown twin) is this text,
  // so it describes the home page as it is: the hero line, one location
  // question above the list, the trust line after the first four businesses, and ONE
  // seasonal section. The old timed location banner is not mentioned.
  it("describes the home page, after the pages and before when-to-use", () => {
    const txt = buildLlmsTxt([tasty]);
    const at = (s) => txt.indexOf(s);
    expect(at("## דף הבית")).toBeGreaterThan(at("## עמודים"));
    expect(at("## מתי להשתמש במהמקור")).toBeGreaterThan(at("## דף הבית"));
    const section = txt.slice(at("## דף הבית"), at("## מתי להשתמש במהמקור"));
    expect(section).toContain("\"אוכל מקומי, במקום אחד\"");
    expect(section).toContain("שאלה אחת על המיקום");
    // Four businesses: one row from lg, two rows of two on a phone.
    expect(section).toContain("אחרי ארבעת בתי העסק הראשונים");
    expect(section).not.toContain("אחרי השורה הראשונה");
    expect(section).toContain("פרק אחד לעונה");
    expect(section).not.toContain("באנר");
  });

  // MEH-2109 (ora phase 1, "Agent instruction / when-to-use"): an English
  // section for agents, after the Hebrew one and before the businesses, that
  // names both ways in (the MCP server and the OpenAPI description).
  it("has an English when-to-use section for agents naming the MCP server and the OpenAPI spec", () => {
    const txt = buildLlmsTxt([tasty]);
    const at = (s) => txt.indexOf(s);
    expect(at("## When to use (for AI agents)")).toBeGreaterThan(at("## מתי להשתמש במהמקור"));
    expect(at("## בתי עסק")).toBeGreaterThan(at("## When to use (for AI agents)"));
    const section = txt.slice(at("## When to use"), at("## בתי עסק"));
    expect(section).toContain("https://mehamakor.co.il/api/mcp");
    expect(section).toContain("https://mehamakor.co.il/openapi.json");
  });

  it("1 business → one line: name, slug URL, description on one line, city", () => {
    const rows = buildLlmsTxt([tasty]).split("\n").filter((l) => l.startsWith("- [ליקה"));
    expect(rows).toEqual([
      `- [ליקה — מעדנייה טבעונית](${SITE_URL}/tasty-v): גבינות טבעוניות על בסיס אגוזים · הוד השרון`,
    ]);
  });

  it("many → one line each; no slug falls back to /producer/<id>; no name is skipped", () => {
    const txt = buildLlmsTxt([tasty, { id: "abc", name: "בלי סלאג" }, { id: "x" }]);
    const section = txt.split("## בתי עסק")[1].split("\n## ")[0].trim().split("\n");
    expect(section).toHaveLength(2);
    expect(section[1]).toBe(`- [בלי סלאג](${SITE_URL}/producer/abc)`);
  });
});

describe("GET /llms.txt (MEH-3953)", () => {
  beforeEach(() => {
    walk.throws = false;
    walk.result = null;
  });

  it("serves plain text with the businesses from the catalog", async () => {
    walk.result = [tasty];
    const res = await GET();
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await res.text()).toContain(`(${SITE_URL}/tasty-v)`);
  });

  it("an unreachable API still serves the pages, without the businesses", async () => {
    walk.throws = true;
    const txt = await (await GET()).text();
    expect(txt).toContain("## עמודים");
    expect(txt).not.toContain("## בתי עסק");
  });
});
