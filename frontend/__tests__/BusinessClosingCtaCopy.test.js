import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";

test("the public business invites use the same translated question", () => {
  const read = (path) => readFileSync(resolve(process.cwd(), path), "utf8");
  const pages = [
    ["app/[locale]/home/HomeStaticBlocks.jsx", /title=\{t\("nav\.business_question"\)\}/],
    ["app/[locale]/about/for-businesses/page.js", /title=\{tNav\("business_question"\)\}/],
  ];
  for (const [path, reference] of pages) expect(read(path)).toMatch(reference);
  // Refs MEH-2827: /about's invite is its closing band, with its own approved
  // line, so the question is not asked there, and must not come back typed in.
  expect(read("app/[locale]/about/AboutClient.jsx")).toMatch(/t\("cta\.heading"\)/);
  expect(read("app/[locale]/about/AboutClient.jsx")).not.toContain("יש לכם עסק?");
  for (const locale of ["he", "en"]) {
    expect(JSON.parse(read(`messages/${locale}.json`)).nav.business_question).toMatch(/\?$/);
  }
});
