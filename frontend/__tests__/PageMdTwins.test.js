// @ts-check
/**
 * MEH-2109 — the Markdown twins of content pages (/about.md, /en/about.md,
 * /map.md, /join/pricing.md) and the Markdown 404 for any other `.md` path.
 * Runs the real route over the real he/en messages.
 */
import { describe, it, expect, vi } from "vitest";
import { createTranslator } from "next-intl";
import he from "@/messages/he.json";
import en from "@/messages/en.json";
import fs from "node:fs";
import path from "node:path";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";

vi.mock("next-intl/server", () => ({
  getTranslations: async (/** @type {{ locale: string, namespace: string }} */ o) =>
    createTranslator({ locale: o.locale, messages: o.locale === "en" ? en : he, namespace: o.namespace }),
}));

// MEH-2109: the route reads the catalog for business twins; none here.
vi.mock("@/lib/catalog-for-cache", () => ({ catalogForCache: async () => [] }));
// MEH-4735: a path that is no page may be a business, so the route asks the
// backend. It answers 404 here: no such business.
vi.mock("@/lib/server-fetch", () => ({ serverFetch: async () => new Response("{}", { status: 404 }) }));

import { GET } from "@/app/agent-md/[...path]/route";

/** @param {string} path e.g. "en/about" */
async function get(path) {
  const res = await GET(new Request(`https://mehamakor.co.il/${path}.md`), {
    params: Promise.resolve({ path: path.split("/") }),
  });
  return { res, body: await res.text() };
}

describe("page twins", () => {
  it("/about.md is the Hebrew about page: its heading, the founders' story and the criteria", async () => {
    const { res, body } = await get("about");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(res.headers.get("x-robots-tag")).toBe("noindex"); // MEH-2109: the HTML page ranks, not its twin
    const c = he.about.consumer;
    expect(body.startsWith(`# ${c.hero.heading}\n`)).toBe(true);
    expect(body).toContain(c.story.p1);
    expect(body).toContain(c.story.p6);
    expect(body).toContain(`- **${c.values.safety.title}**: ${c.values.safety.body}`);
    expect(body).toContain(he.about.signature.name);
    expect(body).not.toMatch(/\{[a-zA-Z_]+\}/);
  });

  it("/en/about.md is the English page, not the Hebrew one", async () => {
    const { res, body } = await get("en/about");
    expect(res.status).toBe(200);
    expect(body.startsWith(`# ${en.about.consumer.hero.heading}\n`)).toBe(true);
    expect(body).not.toContain(he.about.consumer.hero.heading);
    expect(body).toContain("https://mehamakor.co.il/en/contact");
  });

  it("/map.md and /en/map.md say what the map is and where the data lives", async () => {
    for (const [locale, msgs, prefix] of /** @type {const} */ ([["he", he, ""], ["en", en, "/en"]])) {
      const { res, body } = await get(locale === "he" ? "map" : "en/map");
      expect(res.status).toBe(200);
      expect(body.startsWith(`# ${msgs.seo.map.title}\n`)).toBe(true);
      expect(body).toContain(`https://mehamakor.co.il${prefix}/map`);
      expect(body).toContain("https://mehamakor.co.il/openapi.json");
    }
  });

  it("/join/pricing.md is the price list, and /en/join/pricing.md links the English page", async () => {
    const heTwin = await get("join/pricing");
    expect(heTwin.res.status).toBe(200);
    expect(heTwin.body.startsWith(`# ${he.pricing.page.eyebrow}`)).toBe(true);
    expect(heTwin.body).toContain("(https://mehamakor.co.il/join/pricing)");
    const enTwin = await get("en/join/pricing");
    expect(enTwin.res.status).toBe(200);
    expect(enTwin.body.startsWith(`# ${en.pricing.page.eyebrow}`)).toBe(true);
    expect(enTwin.body).toContain("(https://mehamakor.co.il/en/join/pricing)");
    expect(enTwin.body).not.toContain("(https://mehamakor.co.il/join/pricing)");
  });
});

describe("no twin", () => {
  it("an unknown .md path answers 404 with a Markdown body in its locale", async () => {
    const heRes = await get("__ora-404-probe");
    expect(heRes.res.status).toBe(404);
    expect(heRes.res.headers.get("x-robots-tag")).toBe("noindex");
    expect(heRes.res.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(heRes.body.startsWith(`# ${he.errors.not_found.heading}\n`)).toBe(true);
    const enRes = await get("en/producers/x");
    expect(enRes.res.status).toBe(404);
    expect(enRes.body.startsWith(`# ${en.errors.not_found.heading}\n`)).toBe(true);
  });

  it("a path with a literal % answers the Markdown 404, not a 500", async () => {
    const { res } = await get("%zz");
    expect(res.status).toBe(404);
  });

  it("a page path is matched whole: /about/x.md is not /about.md", async () => {
    expect((await get("about/x")).res.status).toBe(404);
  });
});

describe("the next.config.js rewrite that reaches the route", () => {
  // next.config.js cannot be require()d under this suite (SearchRouteRedirect
  // .test.js says why), so the rule's source string is read from the file and
  // run through Next's own path matcher: the match itself is behaviour.
  const raw = fs.readFileSync(path.join(process.cwd(), "next.config.js"), "utf-8");
  const rule = raw.match(/\{\s*source:\s*"([^"]+)",\s*destination:\s*"\/agent-md\/:path",?\s*\}/);
  const match = rule ? getPathMatch(JSON.parse(`"${rule[1]}"`), { removeUnnamedParams: true, strict: true }) : () => false;

  it("is present, and comes after the /api proxy so /api/*.md still reaches the backend", () => {
    expect(rule).not.toBeNull();
    expect(raw.indexOf('source: "/api/:path*"')).toBeGreaterThan(-1);
    expect(raw.indexOf('source: "/api/:path*"')).toBeLessThan(raw.indexOf("/agent-md/:path"));
  });

  it("sends every sampled .md path, with its locale, to the route, and nothing else", () => {
    expect(match("/about.md")).toEqual({ path: "about" });
    expect(match("/en/about.md")).toEqual({ path: "en/about" });
    expect(match("/en/map.md")).toEqual({ path: "en/map" });
    expect(match("/join/pricing.md")).toEqual({ path: "join/pricing" });
    expect(match("/about")).toBe(false);
    expect(match("/about.mdx")).toBe(false);
  });
});
