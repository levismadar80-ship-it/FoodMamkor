// The main join button had three shapes on three pages (Sapir 22/12, «תבדוק את
// כל מה שאולי פספסתי»). Its look is components/join/join-cta.js, and no page writes its own.
import { describe, expect, it } from "vitest";
import fs from "node:fs";

const PAGES = ["join/page.js", "join/pricing/page.js", "join/for/[type]/page.js", "about/for-businesses/page.js"];

describe("one look for the join button", () => {
  it.each(PAGES)("%s takes it from components/join/join-cta.js and draws no other filled link", (page) => {
    const src = fs.readFileSync(`app/[locale]/${page}`, "utf8");
    expect(src).toContain('from "@/components/join/join-cta"');
    const filled = src.match(/<BusinessCtaLink\b[^>]*?className="[^"]*\bbg-(?:action-)?primary\b[^"]*"/gs) ?? [];
    expect(filled).toEqual([]);
  });
});
