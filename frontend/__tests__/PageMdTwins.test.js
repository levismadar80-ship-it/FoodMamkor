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

vi.mock("next-intl/server", () => ({
  getTranslations: async (/** @type {{ locale: string, namespace: string }} */ o) =>
    createTranslator({ locale: o.locale, messages: o.locale === "en" ? en : he, namespace: o.namespace }),
}));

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

  it("/join/pricing.md is the price list", async () => {
    const { res, body } = await get("join/pricing");
    expect(res.status).toBe(200);
    expect(body).toContain("https://mehamakor.co.il/join/pricing");
  });
});

describe("no twin", () => {
  it("an unknown .md path answers 404 with a Markdown body in its locale", async () => {
    const heRes = await get("__ora-404-probe");
    expect(heRes.res.status).toBe(404);
    expect(heRes.res.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(heRes.body.startsWith(`# ${he.errors.not_found.heading}\n`)).toBe(true);
    const enRes = await get("en/producers/x");
    expect(enRes.res.status).toBe(404);
    expect(enRes.body.startsWith(`# ${en.errors.not_found.heading}\n`)).toBe(true);
  });

  it("a page path is matched whole: /about/x.md is not /about.md", async () => {
    expect((await get("about/x")).res.status).toBe(404);
  });
});
