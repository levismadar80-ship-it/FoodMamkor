/**
 * The three guides added 1/12/2026 (pricing, getting found, holiday calendar;
 * Refs MEH-3429). Behaviour: each page is called and the blocks it hands to
 * GuideArticle are read, in both languages.
 *
 * DISCRIMINATION: a block key that is missing from messages comes back as the
 * fallback "guides.<ns>.body.bN" and fails the first assertion; a body key in
 * messages that the page never renders fails the count (copy nobody sees).
 */
import { describe, it, expect, vi } from "vitest";
import { createTranslator } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";

const MESSAGES = { he, en };
vi.mock("next-intl/server", () => ({
  getTranslations: async (arg) => {
    const namespace = typeof arg === "string" ? arg : arg?.namespace;
    const locale = (typeof arg === "object" && arg?.locale) || globalThis.__guideLocale || "he";
    return createTranslator({ locale, messages: MESSAGES[locale], namespace, onError: () => {} });
  },
  setRequestLocale: () => {},
}));

const PAGES = [
  ["product-pricing", "product_pricing"],
  ["getting-found", "getting_found"],
  ["seasonal-calendar", "seasonal_calendar"],
  // MEH-4203: pickup points and delivery days.
  ["delivery-days", "delivery_days"],
  // MEH-4405: WhatsApp Business ready-made replies.
  ["whatsapp-replies", "whatsapp_replies"],
  // MEH-4423: workshops and events; getting paid.
  ["events-workshops", "events_workshops"],
  ["getting-paid", "getting_paid"],
  // MEH-3429: self-check, with the «what we do» list (Sapir 9/12).
  ["self-check", "self_check"],
];

/** Number of strings under body: a plain key is 1, a list is its item count. */
const bodyStrings = (body) => Object.values(body).reduce((n, v) => n + (typeof v === "string" ? 1 : Object.keys(v).length), 0);

describe("new business guides render all their copy", () => {
  for (const [slug, ns] of PAGES) {
    for (const locale of ["he", "en"]) {
      it(`${slug} (${locale})`, async () => {
        globalThis.__guideLocale = locale;
        const { default: Page } = await import(`@/app/[locale]/about/for-businesses/guides/${slug}/page.js`);
        const el = await Page({ params: Promise.resolve({ locale }) });
        // MEH-4124: a `node` block (the pricing calculator) carries no copy of
        // the guide's own; its strings are checked in PricingCalculator.test.jsx.
        const texts = el.props.blocks.filter((b) => b.type !== "node").flatMap((b) => (b.type === "details" ? [b.text, ...(b.list.items ?? [b.list.text])] : b.items ? b.items : [b.text]));
        expect(texts.filter((t) => !t || t.includes("body."))).toEqual([]);
        expect(texts).toHaveLength(bodyStrings(MESSAGES[locale].guides[ns].body));
        expect(el.props.title).toBe(MESSAGES[locale].guides[ns].title);
        expect(el.props.readMinutes).toBeGreaterThan(0);
      });
    }
  }
});

describe("pricing guide places the calculator (MEH-4124)", () => {
  it("one calculator, right after the closed jam-jar example", async () => {
    globalThis.__guideLocale = "he";
    const { default: Page } = await import("@/app/[locale]/about/for-businesses/guides/product-pricing/page.js");
    const { blocks } = (await Page({ params: Promise.resolve({ locale: "he" }) })).props;
    const at = blocks.findIndex((b) => b.type === "node");
    expect(blocks.filter((b) => b.type === "node")).toHaveLength(1);
    expect(blocks[at].node.type.name).toBe("PricingCalculator");
    // 9/12/2026: the example sits in a closed section; the calculator follows it.
    expect(blocks[at - 1].type).toBe("details");
    expect(blocks[at - 1].list.text).toMatch(/^צנצנת ריבה: חומרי גלם 9\u00A0₪/);
  });
});

describe("self-check «what we do» list shows the industry terms (Sapir 9/12)", () => {
  it("seven terms, our own files linked, internal links unlinked", async () => {
    globalThis.__guideLocale = "he";
    const { default: Page } = await import("@/app/[locale]/about/for-businesses/guides/self-check/page.js");
    const { blocks } = (await Page({ params: Promise.resolve({ locale: "he" }) })).props;
    const section = blocks.find((b) => b.type === "details");
    expect(section.id).toBe("what-we-do");
    const list = section.list;
    expect(list.terms.map((x) => x.label)).toEqual(["קישורים פנימיים", "Sitemap", "IndexNow", "Schema.org", "robots.txt", "llms.txt", "MCP"]);
    expect(list.terms[0].href).toBeUndefined();
    expect(list.terms[1].href).toBe("https://mehamakor.co.il/sitemap.xml");
    expect(list.terms).toHaveLength(list.items.length);
    // Every term carries its one-sentence «?» (Sapir 9/12 09:12).
    expect(list.terms.every((x) => x.tip && !x.tip.includes("term_tips."))).toBe(true);
    expect(list.terms[6].tip).toBe(he.guides.self_check.term_tips.mcp);
    expect(section.term).toEqual({ label: "SEO, GEO ו-AI Visibility", href: undefined, tip: he.guides.self_check.term_tips.geo });
  });
});
