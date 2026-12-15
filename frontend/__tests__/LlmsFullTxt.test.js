// @ts-check
/**
 * MEH-4556: /llms-full.txt, every agent-facing text of the site in one file
 * (the llms.txt convention that Anthropic, Stripe and Vercel publish): the
 * /llms.txt index, the content-page twins and one twin per approved business.
 *
 * DISCRIMINATION: before this change there was no app/llms-full.txt route,
 * so the import below failed and every case was red; /llms.txt carried no
 * link to it. The cap cases are pure (buildLlmsFull) and go red if the cap
 * check or the pointer line is removed.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createTranslator } from "next-intl";
import he from "@/messages/he.json";
import en from "@/messages/en.json";

vi.mock("next-intl/server", () => ({
  getTranslations: async (/** @type {{ locale: string, namespace?: string }} */ o) =>
    createTranslator({ locale: o.locale, messages: o.locale === "en" ? en : he, namespace: o.namespace }),
}));
/** @type {any[] | null} */
let catalog = [];
vi.mock("@/lib/catalog-for-cache", () => ({ catalogForCache: async () => catalog }));

import { GET } from "@/app/llms-full.txt/route";
import { buildLlmsFull, LLMS_FULL_CAP } from "@/lib/llms-full";
import { buildLlmsTxt } from "@/lib/llms-txt";
import { formatAiAssistants } from "@/lib/ai-assistants";

const HONEY = { id: "u1", slug: "honey-farm", name: "משק הדבש", short_description: "דבש מהכוורת", city: "חיפה", categories: [] };
const BAKERY = { id: "u2", slug: "bakery", name: "המאפייה של רותי", short_description: "לחם מחמצת", city: "תל אביב-יפו", categories: [] };

async function body() {
  const res = await GET();
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
  return res.text();
}

// One per business twin: the line agent-twins.js writes under each business.
const BIZ = /- MCP: `get_business` \(slug /;

describe("/llms-full.txt", () => {
  beforeEach(() => {
    catalog = [];
  });

  it("starts with the /llms.txt index and carries the content-page twins", async () => {
    catalog = [HONEY];
    const text = await body();
    expect(text.startsWith(buildLlmsTxt([HONEY]).split("\n")[0])).toBe(true);
    // /about's twin and /mcp's twin, from their own messages.
    expect(text).toContain(`# ${he.about.consumer.hero.heading}`);
    expect(text).toContain(`# ${he.mcp_docs.heading.replace("{assistants}", formatAiAssistants("he"))}`);
  });

  it("each page twin once: /about, /map and /mcp are also listed pages, never repeated", async () => {
    const text = await body();
    for (const heading of [he.about.consumer.hero.heading, he.mcp_docs.heading.replace("{assistants}", formatAiAssistants("he"))]) {
      expect(text.split(`\n# ${heading}\n`)).toHaveLength(2);
    }
  });

  it("0 businesses: the pages are there, no business twin", async () => {
    const text = await body();
    expect(text).toContain(`# ${he.about.consumer.hero.heading}`);
    expect(text).not.toMatch(BIZ);
  });

  it("1 business: its own twin, with the MCP pointer", async () => {
    catalog = [HONEY];
    const text = await body();
    expect(text).toContain("# משק הדבש");
    expect(text.match(new RegExp(BIZ, "g"))).toHaveLength(1);
  });

  it("many businesses: one twin each, only from the approved catalog", async () => {
    catalog = [HONEY, BAKERY];
    const text = await body();
    expect(text).toContain("# משק הדבש");
    expect(text).toContain("# המאפייה של רותי");
    expect(text.match(new RegExp(BIZ, "g"))).toHaveLength(2);
  });

  it("the catalog is down: still 200 with the pages, no business section", async () => {
    catalog = null;
    const text = await body();
    expect(text).toContain(`# ${he.about.consumer.hero.heading}`);
    expect(text).not.toMatch(BIZ);
  });
});

describe("buildLlmsFull cap", () => {
  it("keeps every section under the cap", () => {
    const out = buildLlmsFull("# head\n", ["# a\n", "# b\n"]);
    expect(out).toContain("# a");
    expect(out).toContain("# b");
    expect(out).not.toContain("llms.txt");
  });

  it("past the cap it stops at a whole section and points to /llms.txt", () => {
    const big = `# big\n${"x".repeat(LLMS_FULL_CAP)}\n`;
    const out = buildLlmsFull("# head\n", ["# a\n", big, "# c\n"]);
    expect(out).toContain("# a");
    expect(out).not.toContain("# big");
    expect(out).not.toContain("# c");
    expect(out).toContain("/llms.txt");
    expect(new TextEncoder().encode(out).length).toBeLessThanOrEqual(LLMS_FULL_CAP + 400);
  });
});

describe("/llms.txt links the full file", () => {
  it("has an Optional section with /llms-full.txt", () => {
    const text = buildLlmsTxt([HONEY]);
    expect(text).toMatch(/\n## Optional\n\n- \[llms-full\.txt\]\(https:\/\/[^)]+\/llms-full\.txt\)/);
  });
});
