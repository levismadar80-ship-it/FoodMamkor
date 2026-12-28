/**
 * MEH-4380 — the name a page announces about itself follows its language:
 * og:site_name, the iOS home-screen title and the web-app manifest read
 * «Mehamakor» on /en and «מהמקור» on /he (Sapir 07/12/2026, supersedes Q6).
 * Same harness as LayoutMetadataLocale.test.js.
 */
import { beforeAll, describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createTranslator } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";

const MESSAGES = { he, en };
vi.mock("../app/globals.css", () => ({}));
vi.mock("@/app/fonts", () => ({ FONT_VARIABLES: "" }));
vi.mock("../app/fonts", () => ({ FONT_VARIABLES: "" }));
vi.mock("next-intl/server", () => ({
  getTranslations: async ({ locale, namespace }) => createTranslator({ locale, messages: MESSAGES[locale], namespace }),
  getMessages: async () => ({}),
  setRequestLocale: () => {},
}));
for (const m of [
  "@/components/Header", "@/components/VerifyBanner", "@/components/FooterSlot", "@/components/BottomNav",
  "@/components/Toaster", "@/components/CookieBanner", "@/components/IosViewportPin",
  "@/components/SmoothScrollProvider", "@/components/CustomCursor", "@/components/ChatWidgetLazy",
  "@/components/InstallPrompt", "@/components/PrehydrationInputReplay", "@/components/ClarityScript",
  "@/components/SpeedInsightsRedacted",
]) vi.doMock(m, () => ({ default: () => null }));

const params = (locale) => ({ params: Promise.resolve({ locale }) });

// Loading the root layout cold takes seconds: it belongs to the setup, not to
// the 5 s of whichever test runs first.
let layout;
beforeAll(async () => {
  layout = await import("@/app/[locale]/layout");
}, 30_000);

describe("site name per locale (MEH-4380)", () => {
  it("root layout: og:site_name, home-screen title and manifest on /en", async () => {
    const { generateMetadata } = layout;
    const m = await generateMetadata(params("en"));
    expect(m.openGraph.siteName).toBe("Mehamakor");
    expect(m.appleWebApp.title).toBe("Mehamakor");
    expect(m.manifest).toBe("/manifest-en.json");
  });

  it("root layout: unchanged on /he", async () => {
    const { generateMetadata } = layout;
    const m = await generateMetadata(params("he"));
    expect(m.openGraph.siteName).toBe("מהמקור");
    expect(m.appleWebApp.title).toBe("מהמקור");
    expect(m.manifest).toBe("/manifest.json");
  });

  it("a page with its own openGraph (/en/map) carries the Latin site name", async () => {
    const { generateMetadata } = await import("@/app/[locale]/map/page");
    expect((await generateMetadata(params("en"))).openGraph.siteName).toBe("Mehamakor");
    expect((await generateMetadata(params("he"))).openGraph.siteName).toBe("מהמקור");
  });

  // Reads the JSON as data: nothing runs a manifest, so there is no behaviour to call (MEH-3531).
  it("a business page's share card (/en) carries the Latin site name", async () => {
    const { buildProducerMetadata } = await import("@/lib/seo");
    const producer = { id: "p1", slug: "p1", name: "x", description: "", images: [] };
    expect(buildProducerMetadata(producer, "en").openGraph.siteName).toBe("Mehamakor");
    expect(buildProducerMetadata(producer, "he").openGraph.siteName).toBe("מהמקור");
  });

  it("the English manifest names the app in English and starts on /en, LTR", () => {
    const file = path.join(__dirname, "..", "public", "manifest-en.json");
    const m = JSON.parse(fs.readFileSync(file, "utf8"));
    expect(m.short_name).toBe("Mehamakor");
    expect(m.start_url).toBe("/en");
    expect([m.lang, m.dir]).toEqual(["en", "ltr"]);
    expect(`${m.name} ${m.description}`).not.toMatch(/[א-ת]/);
  });
});
