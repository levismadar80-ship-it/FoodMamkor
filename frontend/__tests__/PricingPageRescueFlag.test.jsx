/**
 * MEH-3219 (B16) — the price list does not price rescue bags while the
 * rescue-bag pilot is off (production's default).
 *
 * The page is rendered with the real messages, once per flag state and
 * locale. The word list below is checked against the full copy first, so a
 * clean "off" render cannot mean "the word list matches nothing".
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import { RESCUE_COPY_KEYS, pricingCopyKey, pricingCopyValues } from "../lib/pricing";

const MESSAGES = { he, en };
// MEH-4320: the price list names the product «סל הפתעה», as the rest of the site does.
const BAG_WORDS = { he: /שקית|שקיות|סל הפתעה|סלי הפתעה|סל ששמור|מוצרים או סל/, en: /\bbags?\b/i };

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async ({ locale, namespace }) =>
    createTranslator({ locale, namespace, messages: MESSAGES[locale] }),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href }) => <a href={href}>{children}</a>,
}));
vi.mock("@/components/BusinessCtaLink", () => ({ default: () => null }));
vi.mock("@/components/ClosingCtaBand", () => ({ default: () => null }));
vi.mock("@/components/ui/BackLink", () => ({ default: () => null }));
vi.mock("@/components/brand/SeedMark", () => ({ default: () => null }));

import PricingPage from "@/app/[locale]/join/pricing/page";

async function renderPage(locale, flag) {
  vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", flag);
  return renderToStaticMarkup(await PricingPage({ params: Promise.resolve({ locale }) }));
}

afterEach(() => vi.unstubAllEnvs());

describe("price list and the rescue-bag flag (MEH-3219)", () => {
  it.each(["he", "en"])("%s: bags on — the bag price is on the page", async (locale) => {
    const html = await renderPage(locale, "true");
    expect(html).toMatch(BAG_WORDS[locale]);
  });

  it.each(["he", "en"])("%s: bags off — no sentence on the page mentions a bag", async (locale) => {
    const html = await renderPage(locale, "false");
    expect(html.length).toBeGreaterThan(2000);
    expect(html).not.toMatch(BAG_WORDS[locale]);
  });

  // MEH-4320: a product order handed over is counted, with or without bags.
  it.each(["he", "en"])("%s: the product-order fee line is on the page in both flag states", async (locale) => {
    const t = createTranslator({ locale, namespace: "pricing.page", messages: MESSAGES[locale] });
    const line = t("fee_item_order", pricingCopyValues());
    expect(line).toMatch(/\d+%/);
    for (const flag of ["true", "false"]) {
      const html = await renderPage(locale, flag);
      expect(html, `${locale} bags=${flag}`).toContain(line);
    }
  });

  it.each(["he", "en"])("%s: every bag sentence under pricing.page has a twin without bags", (locale) => {
    const page = MESSAGES[locale].pricing.page;
    const withBags = Object.keys(page).filter(
      (key) => !key.endsWith("_no_rescue") && BAG_WORDS[locale].test(page[key]),
    );
    // The whole lines that are only about bags are dropped (the coming list's
    // two in comingPrices, PricingNextList.test.jsx; the table row in
    // comparisonRows), the rest are swapped.
    const dropped = ["fee_item_bag", "table_bag", "coming_bagFee", "coming_subBagFee"];
    expect(withBags.sort()).toEqual([...RESCUE_COPY_KEYS, ...dropped].sort());
    for (const key of RESCUE_COPY_KEYS) {
      const twin = page[pricingCopyKey(key, false)];
      expect(twin, `${locale} ${key}_no_rescue`).toBeTypeOf("string");
      expect(twin).not.toMatch(BAG_WORDS[locale]);
      expect(pricingCopyKey(key, true)).toBe(key);
    }
    expect(pricingCopyKey("notice_body", false)).toBe("notice_body");
  });

  // The terms are one text for both flag states: they name the reduced
  // commission by what subscribers pay, never a per-bag fee. The places a
  // bag is named are the list of what «paid bookings» are and the day each kind
  // is counted on (approved 24/12/2026), and that a bag's fee is a fixed amount
  // (approved 25/12/2026), without the amount, and what happens to one nobody
  // marked (approved 25/12/2026). «unpaid» says that a new bag closes too (MEH-4843).
  const NAMED_BAGS = /** @type {Record<string, RegExp>} */ ({
    nochoice: /ושמירת סלי הפתעה|סל הפתעה ביום שבו נאסף|and reserving surprise bags|a surprise bag on the day it is collected/g,
    unmarked: /על סל הפתעה שנשמר ללקוח|הסל ייחשב סל שנאסף|a surprise bag kept for a customer|the bag as collected/g,
    unpaid: /ולא לפרסם סל הפתעה חדש|publish a new surprise bag/g,
    threshold: /על סל הפתעה העמלה היא סכום קבוע|On a surprise bag the commission is a fixed amount/g,
  });
  it.each(["he", "en"])("%s: the terms' pricing section names no bag fee", (locale) => {
    const section = MESSAGES[locale].terms_business.sections.pricing;
    expect(Object.keys(section).length).toBeGreaterThan(10);
    for (const [key, text] of Object.entries(section)) {
      const rest = text.replace(NAMED_BAGS[key] ?? "", "");
      expect(rest, `${locale} terms_business.sections.pricing.${key}`).not.toMatch(BAG_WORDS[locale]);
    }
  });
});
