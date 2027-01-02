// @ts-check
/**
 * MEH-4316 — /join/rescue («איך מוכרים סלי הפתעה») and /join/group-buys
 * («איך פותחים קבוצת רכישה»), the two explainer pages next to /join/orders.
 *
 * Rendered with the real messages in both locales. What they must hold:
 * every placeholder filled; no «עמלה» and no notice-days line (Sapir 4/12);
 * the bag limits the copy states are the backend's; every «quoted» button
 * name is a real label elsewhere in the site's copy; the links go where the
 * copy says; the questions start closed; the bags page is gone with its flag.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import { BUSINESS_FEATURES } from "@/lib/business-features";
import { GROUP_BUYS_GUIDE_PATH, RESCUE_GUIDE_PATH, rescueGuideLive } from "@/lib/tool-guides";
import { rescueBagsEnabled } from "@/lib/rescue";
import { pricingCopyValues } from "@/lib/pricing";
import { liveSitemapStaticPages } from "@/lib/sitemap-static";

/** @type {Record<string, any>} */
const MESSAGES = { he, en };

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async (/** @type {any} */ { locale, namespace }) =>
    createTranslator({ locale, namespace, messages: MESSAGES[locale] }),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: (/** @type {any} */ { children, href, ...rest }) => <a href={href} data-testid={rest["data-testid"]}>{children}</a>,
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/components/ui/BackLink", () => ({ default: () => null }));
vi.mock("@/components/brand/SeedMark", () => ({ default: () => null }));

import RescueGuidePage from "@/app/[locale]/join/rescue/page";
import GroupBuysGuidePage from "@/app/[locale]/join/group-buys/page";

const ROOT = join(__dirname, "..", "..");

afterEach(() => vi.unstubAllEnvs());

const PAGES = [
  { name: "rescue", Page: RescueGuidePage, ns: "rescue_guide", testId: "rescue-guide", cta: "/producer/dashboard/rescue", faq: 5 },
  { name: "group-buys", Page: GroupBuysGuidePage, ns: "group_buys_guide", testId: "group-buys-guide", cta: "/producer/dashboard/group-buys", faq: 7 },
];

/** @param {any} Page @param {string} locale */
async function render(Page, locale) {
  vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
  // The page returns <ToolGuide>, an async server component: resolve it
  // here, since renderToStaticMarkup renders synchronous trees only.
  const el = await Page({ params: Promise.resolve({ locale }) });
  const html = renderToStaticMarkup(await el.type(el.props));
  const doc = new DOMParser().parseFromString(html, "text/html");
  return { doc, text: doc.body.textContent ?? "" };
}

describe.each(PAGES)("/join/$name", ({ Page, ns, testId, cta, faq }) => {
  describe.each(["he", "en"])("in %s", (locale) => {
    it("fills every placeholder and never says «עמלה» or the notice days", async () => {
      const { text } = await render(Page, locale);
      expect(text).toContain(MESSAGES[locale][ns].h1);
      expect(text).not.toMatch(/[{}]/);
      // A missing key renders as its dotted path (a SHARED fallback gone stale).
      expect(text).not.toMatch(/[a-z]+_[a-z_]+\.[a-z_]+/);
      expect(text).not.toMatch(/עמלה|commission/i);
      expect(text).not.toContain(String(pricingCopyValues().noticeDays));
    });

    it("links to the tool's dashboard screen, signup and contact", async () => {
      const { doc } = await render(Page, locale);
      /** @param {string} id */
      const href = (id) => doc.querySelector(`[data-testid="${testId}-${id}"]`)?.getAttribute("href");
      expect(href("cta")).toBe(cta);
      expect(href("cta-bottom")).toBe(cta);
      expect(href("register")).toBe("/register/producer");
      expect(href("contact")).toBe("/contact");
    });

    it("starts with every question closed", async () => {
      const { doc } = await render(Page, locale);
      const items = [...doc.querySelectorAll(`[data-testid="${testId}-faq-item"]`)];
      expect(items).toHaveLength(faq);
      expect(items.filter((d) => d.hasAttribute("open"))).toHaveLength(0);
    });
  });

  // A «quoted» name tells the owner which button to press; it must be a label
  // the site really shows. Every other namespace is the haystack.
  it("every «quoted» name in the Hebrew copy is a label the site shows", () => {
    const { [ns]: _own, rescue_guide: _r, group_buys_guide: _g, ...rest } = he;
    const haystack = JSON.stringify(rest);
    const quoted = [...JSON.stringify(he[ns]).matchAll(/\\"(.+?)\\"/g)].map((m) => m[1]);
    expect(quoted.length).toBeGreaterThan(3);
    for (const label of quoted) expect(haystack, label).toContain(label);
  });
});

describe("the bag limits on /join/rescue are the backend's", () => {
  // Source text on purpose: nothing runs the Python and this page together.
  it.each([
    ["RESCUE_MAX_QTY_PER_ORDER", "customer_2_body"],
    ["RESCUE_MAX_QTY_PER_OFFER", "setup_3_body"],
  ])("%s", (name, key) => {
    const match = readFileSync(join(ROOT, "backend/app/models/rescue.py"), "utf8").match(new RegExp(`^${name} = (\\d+)$`, "m"));
    expect(match, name).not.toBeNull();
    for (const msgs of [he, en]) expect(msgs.rescue_guide[key]).toContain(String(match?.[1]));
  });
});

describe("flag and registry", () => {
  it("/join/rescue is not found while the bags flag is off", async () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "false");
    await expect(RescueGuidePage({ params: Promise.resolve({ locale: "he" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  // rescueGuideLive re-reads the bags flag so the guides pages don't import
  // lib/rescue; it must never disagree with the flag's owner.
  it.each([undefined, "", "true", "false", "1"])("rescueGuideLive agrees with rescueBagsEnabled for %s", (value) => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", value);
    expect(rescueGuideLive()).toBe(rescueBagsEnabled());
  });

  // Spec 57 and app/sitemap.js read this list: a 404 page must never be in it.
  it("the sitemap offers /join/rescue only while the bags flag is on", () => {
    const paths = () => liveSitemapStaticPages().map((p) => p.path);
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "false");
    expect(paths()).not.toContain(RESCUE_GUIDE_PATH);
    expect(paths()).toContain(GROUP_BUYS_GUIDE_PATH);
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
    expect(paths()).toContain(RESCUE_GUIDE_PATH);
  });

  it("the tool registry points the two tools at these pages", () => {
    const guides = Object.fromEntries(BUSINESS_FEATURES.filter((f) => f.guide).map((f) => [f.id, f.guide]));
    expect(guides.rescue_bags).toBe(RESCUE_GUIDE_PATH);
    expect(guides.group_buys).toBe(GROUP_BUYS_GUIDE_PATH);
  });
});
