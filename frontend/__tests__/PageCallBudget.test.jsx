/**
 * MEH-4467: how many reads of the server one page view costs.
 *
 * On 02/01/2027 one region page asked the server ~20 lists at once, and the
 * home page 16. The server builds lists one at a time, so each page waited
 * behind itself, and a read that gave up after 2.5 s reached Sentry as an
 * AbortError.
 *
 * Two assertions, and the second is the one that lasts (the idea of GitLab's
 * QueryRecorder: compare a small world with a large one, not with a number):
 *   1. a page stays within its budget;
 *   2. more categories, towns and businesses do not add a single read.
 *
 * A read is a distinct URL: Next answers the same URL once per render.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProducerDetailSchema } from "@/lib/schemas";
import { contractRow, uuidFor } from "./helpers/contract-row";
import { REGION_KEYS, regionCities } from "@/lib/region-pages";

const serverFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server-fetch", () => ({ serverFetch }));
vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {} }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal()),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("next-intl/server", () => ({
  setRequestLocale: () => {},
  getTranslations: async () => Object.assign((key) => key, { has: () => false, raw: (key) => key }),
}));
vi.mock("@/i18n/navigation", () => ({ Link: ({ children }) => children }));
vi.mock("@/lib/holidays", async (importOriginal) => ({
  ...(await importOriginal()),
  getActiveHoliday: () => ({ key: "chanuka", upcoming: true, searchParams: { q: "שמן זית" }, categorySlug: "cat-0" }),
}));
vi.mock("@/components/landing/LandingListingPage", () => ({ default: () => null }));
vi.mock("@/components/ProducersClient", () => ({ default: () => null }));
vi.mock("@/app/[locale]/map/MapClient", () => ({ default: () => null }));
vi.mock("@/app/[locale]/home/HomeClient", () => ({ default: () => null }));
vi.mock("@/components/i18n/RouteMessagesProvider", () => ({ default: ({ children }) => children }));
vi.mock("@/lib/client-messages", () => ({ routeMessages: () => [] }));
vi.mock("@/lib/home-hero-image", () => ({ preloadHeroImage: () => {} }));
vi.mock("@/lib/top-categories", async (importOriginal) => ({ ...(await importOriginal()), siteTopCategoryList: async () => null }));

import HomePage from "@/app/[locale]/page.js";
import CategoriesPage from "@/app/[locale]/categories/page";
import CategoryPage from "@/app/[locale]/producers/[category]/page";
import RegionPage from "@/app/[locale]/producers/region/[region]/page";
import CellPage from "@/app/[locale]/producers/[category]/[region]/page";
import DietPage from "@/app/[locale]/producers/diet/[dietSlug]/page";
import ProducersPage from "@/app/[locale]/producers/page";
import MapPage from "@/app/[locale]/map/page";
import sitemap from "@/app/sitemap";

/** `perCell` businesses in each category of each region. */
function world({ categories, regions, perCell }) {
  const cats = Array.from({ length: categories }, (_x, i) => ({ id: i + 1, slug: `cat-${i}`, name: `קטגוריה ${i}` }));
  const producers = cats.flatMap((category) =>
    REGION_KEYS.slice(0, regions).flatMap((region) =>
      Array.from({ length: perCell }, (_x, i) => {
        const name = `${category.slug}-${region}-${i}`;
        return contractRow(ProducerDetailSchema, { id: uuidFor(name), name, slug: name, city: regionCities(region)[0], categories: [category], has_vegan_products: true });
      }),
    ),
  );
  return { cats, producers };
}

/** GET /categories and GET /producers as the server answers them. */
function serve({ cats, producers }) {
  serverFetch.mockImplementation(async (input) => {
    const url = new URL(String(input), "http://x");
    const answer = (body, total = 0) => new Response(JSON.stringify(body), { headers: { "x-total-count": String(total) } });
    if (url.pathname.endsWith("/categories")) return answer(cats);
    const detail = producers.find((p) => url.pathname.endsWith(`/producers/${p.id}`));
    if (detail) return answer(detail);
    if (!url.pathname.endsWith("/producers")) return answer(url.pathname.endsWith("/stats") ? {} : []);
    const query = url.searchParams;
    const towns = query.getAll("cities");
    const matching = producers.filter(
      (p) =>
        (!query.get("category") || String(p.categories[0].id) === query.get("category")) &&
        (towns.length === 0 || towns.includes(p.city)),
    );
    const offset = Number(query.get("offset") ?? 0);
    return answer(matching.slice(offset, offset + Number(query.get("limit") ?? 100)), matching.length);
  });
}

async function readsOf(render, size) {
  serve(world(size));
  serverFetch.mockClear();
  await render();
  return [...new Set(serverFetch.mock.calls.map(([url]) => String(url)))];
}

const SMALL = { categories: 2, regions: 2, perCell: 5 };
const LARGE = { categories: 3, regions: 6, perCell: 5 };
const params = (values) => ({ params: Promise.resolve({ locale: "he", ...values }) });
const isList = (url) => /\/producers(\?|$)/.test(url);

/**
 * Every page that lists or counts businesses, by its file under app/.
 * reads = everything the page asks; lists = how many of them are business
 * lists, the heavy ones. A new read that the catalog already answers belongs in
 * lib/catalog-counts.js (readWholeCatalog), not in a higher number here.
 */
const PAGES = [
  { file: "[locale]/page.js", render: () => HomePage(params()), reads: 12, lists: 4 },
  { file: "[locale]/categories/page.js", render: () => CategoriesPage(params()), reads: 2, lists: 1 },
  { file: "[locale]/producers/page.jsx", render: () => ProducersPage({ ...params(), searchParams: Promise.resolve({}) }), reads: 3, lists: 2 },
  { file: "[locale]/producers/[category]/page.js", render: () => CategoryPage(params({ category: "cat-0" })), reads: 3, lists: 2 },
  { file: "[locale]/producers/region/[region]/page.js", render: () => RegionPage(params({ region: REGION_KEYS[0] })), reads: 3, lists: 2 },
  { file: "[locale]/producers/[category]/[region]/page.js", render: () => CellPage(params({ category: "cat-0", region: REGION_KEYS[0] })), reads: 3, lists: 2 },
  { file: "[locale]/producers/diet/[dietSlug]/page.js", render: () => DietPage(params({ dietSlug: "vegan" })), reads: 2, lists: 2 },
  { file: "[locale]/map/page.js", render: () => MapPage(params()), reads: 1, lists: 1 },
  { file: "sitemap.js", render: () => sitemap(), reads: 12, lists: 3 },
];

/**
 * Pages that read the server but not once per business, town or category: one
 * entity by its address, or a fixed list. Each was read on 02/01/2027.
 */
const FIXED_READS = [
  "[locale]/(whats-on)/events/page.js",
  "[locale]/(whats-on)/experiences/page.js",
  "[locale]/(whats-on)/layout.js",
  "[locale]/[slug]/page.js",
  "[locale]/[slug]/recipes/[recipe_id]/page.jsx",
  "[locale]/about/page.js",
  "[locale]/c/[token]/page.js",
  "[locale]/cart/page.js",
  "[locale]/claim/[token]/page.js",
  "[locale]/claim/page.js",
  "[locale]/dev/viewport-home/page.jsx",
  "[locale]/draft-preview/[token]/page.js",
  "[locale]/events/[id]/page.js",
  "[locale]/experiences/[id]/page.js",
  "[locale]/favorites/shared/[token]/page.js",
  "[locale]/freshness/confirm/page.js",
  "[locale]/group-buys/[id]/page.js",
  "[locale]/group-buys/page.js",
  "[locale]/join/for/[type]/page.js",
  "[locale]/join/page.js",
  "[locale]/layout.js",
  "[locale]/organizers/[slug]/page.js",
  "[locale]/producer/[id]/page.js",
  "[locale]/producers/holiday/[holidaySlug]/page.js",
  "[locale]/producers/season/page.js",
  "[locale]/rescue/page.jsx",
  "[locale]/stories/[slug]/page.js",
  "[locale]/v/[token]/page.js",
  "agent-md/[...path]/route.js",
  "index.md/route.js",
  "llms-full.txt/route.js",
  "llms.md/route.js",
  "llms.txt/route.js",
  "og/business/[file]/route.js",
  "openapi.json/route.js",
  "schema-feed.jsonl/route.js",
];

const ROOT = process.cwd();

/** The file an import points at, or null when it is a package. */
function resolveImport(from, specifier) {
  const alias = specifier.startsWith("@/");
  if (!alias && !specifier.startsWith(".")) return null;
  const base = alias ? path.join(ROOT, specifier.slice(2)) : path.resolve(path.dirname(from), specifier);
  return ["", ".js", ".jsx"].map((end) => base + end).find((file) => /\.jsx?$/.test(file) && existsSync(file)) ?? null;
}

/** Does this file, or server code it imports, call serverFetch? */
function readsServer(file, seen = new Set()) {
  if (seen.has(file)) return false;
  seen.add(file);
  const source = readFileSync(file, "utf8").replace(/^[ \t]*(?:\*|\/\/|\/\*).*$/gm, "");
  if (/^["']use client["']/m.test(source)) return false;
  if (/\bserverFetch\(/.test(source) && !file.endsWith("lib/server-fetch.js")) return true;
  return [...source.matchAll(/^import\s[^;]*?from\s+["']([^"']+)["']/gm)].some(([, specifier]) => {
    const imported = resolveImport(file, specifier);
    return imported !== null && readsServer(imported, seen);
  });
}

beforeEach(() => serverFetch.mockReset());

describe("reads of the server per page view", () => {
  it.each(PAGES)("$file: within $reads reads, $lists of them lists, in a small and in a large catalog", async ({ render, reads, lists }) => {
    const small = await readsOf(render, SMALL);
    const large = await readsOf(render, LARGE);
    expect(small.length, "the page read nothing: this test no longer sees its reads").toBeGreaterThan(0);
    expect(large.length, large.join("\n")).toBe(small.length);
    expect(large.length, large.join("\n")).toBeLessThanOrEqual(reads);
    expect(large.filter(isList).length, large.join("\n")).toBeLessThanOrEqual(lists);
  });

  it("every page that reads the server is counted above or listed as fixed", () => {
    const app = path.join(ROOT, "app");
    const reading = readdirSync(app, { recursive: true, encoding: "utf8" })
      .filter((file) => /(^|\/)(page|layout|route|sitemap)\.jsx?$/.test(file))
      .filter((file) => readsServer(path.join(app, file)))
      .sort();
    expect(reading).toEqual([...PAGES.map((page) => page.file), ...FIXED_READS].sort());
  });
});
