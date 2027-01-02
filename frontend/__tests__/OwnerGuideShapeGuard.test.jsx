/**
 * Every business guide keeps the shape Sapir approved on 9/12/2026
 * (docs/guides/WRITING_GUIDES.md): a short opening, numbered steps first,
 * and the depth in closed sections. Big help centers hold the same shape
 * (Google developer style guide «Procedures»: numbered steps, one imperative
 * verb each; Microsoft style guide: a procedure fits one screen, about seven
 * steps).
 *
 * Behaviour: each guide page is called and the blocks it hands to
 * GuideArticle are measured, in Hebrew. What no test can check (a step
 * starting with a verb, a topic another guide already covers) is the
 * rule-5a reviewer's job, per the writing rule.
 *
 * DISCRIMINATION: the guides as they read on 8/12 (customer-messages opened
 * with three paragraphs, 4,000+ visible characters, no numbered steps) fail
 * «opens with steps» and the visible-length cap.
 */
import { describe, it, expect, vi } from "vitest";
import { createTranslator } from "next-intl";
import he from "../messages/he.json";
import { BUSINESS_GUIDES } from "@/lib/owner-guides";

vi.mock("next-intl/server", () => ({
  getTranslations: async (arg) => {
    const namespace = typeof arg === "string" ? arg : arg?.namespace;
    return createTranslator({ locale: "he", messages: he, namespace, onError: () => {} });
  },
  setRequestLocale: () => {},
}));

/** A guide whose first block is not its step list, and why. Only shrinks. */
const OPENS_DIFFERENTLY = {
  // Routes each kind of business to its sections before any step.
  "delivery-days": "\"למי המדריך\" list first",
  // One heading per step, each followed by its dashboard screenshot (MEH-3429).
  "self-check": "a step per heading",
};

const MAX_SUBTITLE = 200; // the opening: why the guide matters, one or two sentences
const MAX_STEPS = 7;
const MAX_STEP = 220; // one step, one or two lines on a phone
const MAX_VISIBLE = 2200; // text shown before any closed section is opened
/** A guide allowed more visible text, and why. Only shrinks. */
const LONGER = {
  // A reference guide with seven sections, each with its own steps; read by
  // section, not top to bottom (Sapir approved its shape 9/12/2026).
  "delivery-days": 3100,
};

async function blocksOf(slug) {
  const { default: Page } = await import(`@/app/[locale]/about/for-businesses/guides/${slug}/page.js`);
  return (await Page({ params: Promise.resolve({ locale: "he" }) })).props;
}

describe("every business guide keeps the approved shape (9/12/2026)", () => {
  it("covers every guide in the list", () => {
    expect(BUSINESS_GUIDES.length).toBeGreaterThanOrEqual(12);
  });

  for (const g of BUSINESS_GUIDES) {
    it(g.slug, async () => {
      const { subtitle, blocks, readMinutes } = await blocksOf(g.slug);
      // The page and the dashboard list show one reading time (9/12: two pages said 4 and 6).
      expect(readMinutes, "reading time comes from lib/owner-guides.js").toBe(g.readMinutes);
      expect(subtitle.length, "an opening that says why").toBeGreaterThan(20);
      expect(subtitle.length, "the opening is one or two sentences").toBeLessThanOrEqual(MAX_SUBTITLE);

      const content = blocks.filter((b) => b.type !== "node");
      if (!OPENS_DIFFERENTLY[g.slug]) expect(content[0].type, "steps come first").toBe("ol");

      for (const ol of content.filter((b) => b.type === "ol")) {
        expect(ol.items.length).toBeGreaterThanOrEqual(2);
        expect(ol.items.length, `${ol.key}: at most ${MAX_STEPS} steps`).toBeLessThanOrEqual(MAX_STEPS);
        for (const step of ol.items) expect(step.length, `a short step: ${step.slice(0, 40)}…`).toBeLessThanOrEqual(MAX_STEP);
      }

      const visible = content
        .filter((b) => b.type !== "details")
        .flatMap((b) => b.items ?? [b.text ?? ""])
        .join("").length;
      expect(visible, "depth goes in closed sections").toBeLessThanOrEqual(LONGER[g.slug] ?? MAX_VISIBLE);
    });
  }
});
