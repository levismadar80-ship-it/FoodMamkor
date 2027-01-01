/**
 * Module:   listAndGuideJsonLd.test
 * Purpose:  The structured data of /producers and of the owner guides says what
 *           the page shows, and both pages really print it.
 * Related:  lib/item-list-node.js, lib/guide-article-json-ld.js.
 * History:  MEH-4467 (creation).
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildGuideArticleJsonLd } from "@/lib/guide-article-json-ld";
import { buildItemListNode } from "@/lib/item-list-node";

const read = (file) => fs.readFileSync(path.join(process.cwd(), file), "utf8");
const pageUrl = "https://mehamakor.co.il/producers";

describe("ItemList of the businesses list", () => {
  it.each([0, 1, 24])("%i businesses on the page, as many in the data", (n) => {
    const items = Array.from({ length: n }, (_, i) => ({ name: `עסק ${i}`, url: `${pageUrl}/${i}` }));
    const node = buildItemListNode({ name: "כל בתי העסק", pageUrl, items });
    expect(node.numberOfItems).toBe(n);
    expect(node.itemListElement.map((e) => e.position)).toEqual(items.map((_, i) => i + 1));
  });

  it("/producers prints it", () => {
    expect(read("app/[locale]/producers/page.jsx")).toContain("...buildItemListNode({");
  });
});

describe("Article of an owner guide", () => {
  it("carries the title, the page and the publisher, and no made-up date", () => {
    const node = buildGuideArticleJsonLd({ title: "איך מבקשים ביקורת", description: "", url: pageUrl, locale: "he" });
    expect(node).toMatchObject({ "@type": "Article", headline: "איך מבקשים ביקורת", mainEntityOfPage: pageUrl });
    expect(node.publisher.name).toBe("מהמקור");
    expect(node.description).toBeUndefined();
    expect(Object.keys(node).filter((key) => key.startsWith("date"))).toEqual([]);
  });

  it("the shared guide page prints it", () => {
    expect(read("components/GuideArticle.jsx")).toContain("buildGuideArticleJsonLd({");
  });
});

describe("robots.txt", () => {
  it("lets a crawler into the pages that say noindex, so it can read it", () => {
    expect(read("public/robots.txt")).not.toMatch(/^Disallow: (\/en)?\/(login|register)/m);
  });
});
