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

  // Two guides had written the same button again, and one was half as wide on a
  // phone (29/12/2026).
  it("no join page or part writes a filled link of its own", () => {
    const files = ["app/[locale]/join", "components/join"].flatMap((dir) =>
      fs.readdirSync(dir, { recursive: true }).filter((f) => /\.jsx?$/.test(f) && f !== "join-cta.js").map((f) => `${dir}/${f}`));
    expect(files.length).toBeGreaterThan(15);
    const own = files.filter((f) => /rounded-full[^"`]*\bbg-(?:action-)?primary(?![/-])[^"`]*\bfont-(?:medium|semibold)/.test(fs.readFileSync(f, "utf8")));
    expect(own).toEqual([]);
  });
});
