import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";

test("the three public business invites use the same translated question", () => {
  const read = (path) => readFileSync(resolve(process.cwd(), path), "utf8");
  const pages = [
    ["app/[locale]/home/HomeStaticBlocks.jsx", /title=\{t\("nav\.business_question"\)\}/],
    ["app/[locale]/about/AboutClient.jsx", /tMainNav\("business_question"\)/],
    ["app/[locale]/about/for-businesses/page.js", /title=\{tNav\("business_question"\)\}/],
  ];
  for (const [path, reference] of pages) expect(read(path)).toMatch(reference);
  for (const locale of ["he", "en"]) {
    expect(JSON.parse(read(`messages/${locale}.json`)).nav.business_question).toMatch(/\?$/);
  }
});
