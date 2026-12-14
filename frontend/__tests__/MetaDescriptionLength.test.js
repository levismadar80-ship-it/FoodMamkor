// MEH-4459: Bing's site scan (08/12) flagged short meta descriptions. Every
// description below is what a search result shows under the link of a page in
// the sitemap; each stays between 100 and 160 characters, in both languages.
// Templates are measured with realistic values filled in.
import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: () => {} }));
import he from "@/messages/he.json";
import en from "@/messages/en.json";
import { rankCategorySlugs, topCategoryList } from "@/lib/top-categories";

const get = (msgs, path) => path.split(".").reduce((o, k) => o?.[k], msgs);
const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");

const KEYS = [
  "seo.site.description_types",
  "producers.index_meta.description_types",
  "region_only_pages.meta_description_types",
  "seo.map.description",
  "about_badges.meta_description",
  "accessibility.meta_description",
  "terms.meta_description",
  "seo.join.description",
  "seo.join_tools.description",
  "seo.pricing.description",
  "seo.group_buys_guide.description",
  "seo.register_producer.description",
  "holiday_pages.meta_description",
  "category_pages.meta_description",
];
const VARS = {
  he: { types: "דבש, שמנים, עוגות וקינוחים, פירות", count: "12", region_in: "בשרון", category: "דבש", tagline: "פירות הארץ ומוצרי עונה טריים", name: "סוכות" },
  en: { types: "Honey, Oils, Cakes and desserts, Fruit", count: "12", region_in: "the Sharon", category: "honey", tagline: "Fruit of the land and fresh seasonal produce", name: "Sukkot" },
};

describe.each([["he", he], ["en", en]])("meta descriptions (%s)", (locale, msgs) => {
  it.each(KEYS)("%s is 100–160 characters", (key) => {
    const raw = get(msgs, key);
    expect(typeof raw).toBe("string");
    const text = fill(raw, VARS[locale]);
    expect(text.length).toBeGreaterThanOrEqual(100);
    expect(text.length).toBeLessThanOrEqual(160);
  });
});

describe("top categories", () => {
  const p = (...slugs) => ({ categories: slugs.map((slug) => ({ slug })) });
  it("ranks by how many businesses carry a category, ties by slug, a business counted once", () => {
    const producers = [p("honey", "honey"), p("honey", "oil"), p("fruit"), p("oil"), p("veg", "fruit"), p("bread")];
    expect(rankCategorySlugs(producers, 4)).toEqual(["fruit", "honey", "oil", "bread"]);
  });
  it("names them in the page's language and skips a slug with no name", () => {
    const producers = [p("honey"), p("honey"), p("no-such-slug"), p("oil")];
    expect(topCategoryList(producers, "he")).toBe(`${he.category_names.honey}, ${he.category_names.oil}`);
    expect(topCategoryList(producers, "en")).toBe(`${en.category_names.honey}, ${en.category_names.oil}`);
  });
  it("no businesses → empty string, so the page uses the line without types", () => {
    expect(topCategoryList([], "he")).toBe("");
  });
});
