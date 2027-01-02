/**
 * MEH-4605 (finding 9, «כותרת 404») — the global 404's <title> was a bare
 * «404»: no words, no brand, the same in Hebrew and English. It is now the
 * page's own heading in the path's locale, in the site's one title pattern
 * «{title} | מהמקור» (MEH-2853). global-not-found.js replaces the root layout,
 * so the layout's `%s | brand` template never reaches it; the brand is added
 * by the file itself, once.
 *
 * Cells: he · en · still noindex. Real messages (next-intl createTranslator).
 */
import { JSDOM } from "jsdom";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi } from "vitest";
import { createTranslator } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";

const MESSAGES = { he, en };
let locale = "he";

vi.mock("next-intl/server", () => ({
  getLocale: async () => locale,
  getMessages: async () => ({}),
  getTranslations: async ({ locale: l, namespace }) =>
    createTranslator({ locale: l, messages: MESSAGES[l], namespace }),
}));
// The document's own tree is not under test, only its metadata.
vi.mock("../app/globals.css", () => ({}));
vi.mock("../app/fonts", () => ({ FONT_VARIABLES: "" }));
for (const m of ["@/components/Header", "@/components/FooterSlot", "@/components/BottomNav"]) {
  vi.doMock(m, () => ({ default: () => null }));
}
vi.mock("@/lib/auth-context", () => ({ AuthProvider: ({ children }) => children }));

const load = () => import("@/app/global-not-found");

describe("MEH-4605 — the global 404's title", () => {
  it("Hebrew: the heading, then the brand once", async () => {
    locale = "he";
    const { generateMetadata } = await load();
    const meta = await generateMetadata();
    expect(meta.title).toBe("לא מצאנו את הדף הזה | מהמקור");
  });

  it("English: the English heading and the Latin brand", async () => {
    locale = "en";
    const { generateMetadata } = await load();
    const meta = await generateMetadata();
    expect(meta.title).toBe("We couldn't find this page | Mehamakor");
  });

  it("stays noindex", async () => {
    locale = "he";
    const { generateMetadata } = await load();
    const meta = await generateMetadata();
    expect(meta.robots).toEqual({ index: false, follow: false });
  });
});

// The whole <head> runs, as in a browser: whichever script sets the language,
// and however it is written, the answer is what is checked.
describe("404 locale before hydration", () => {
  it.each([
    ["/en", "en"],
    ["/en/missing", "en"],
    ["/english", "he"],
    ["/constructor", "he"],
    ["/", "he"],
  ])("%s", async (pathname, lang) => {
    const { default: Page } = await load();
    const html = Page();
    const head = html.props.children[0];
    const dom = new JSDOM(
      `<html lang="${html.props.lang}" dir="${html.props.dir}">${renderToStaticMarkup(head)}</html>`,
      { url: `https://example.org${pathname}`, runScripts: "dangerously" },
    );
    const root = dom.window.document.documentElement;
    expect(root.lang).toBe(lang);
    expect(root.dir).toBe(lang === "en" ? "ltr" : "rtl");
    dom.window.close();
  });
});
