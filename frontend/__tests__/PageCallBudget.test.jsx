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
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProducerDetailSchema } from "@/lib/schemas";
import { contractRow, uuidFor } from "./helpers/contract-row";
import { REGION_KEYS, regionCities } from "@/lib/region-pages";

const serverFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server-fetch", () => ({ serverFetch }));
vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {} }));
vi.mock("next/navigation", () => ({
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
vi.mock("@/app/[locale]/home/HomeClient", () => ({ default: () => null }));
vi.mock("@/components/i18n/RouteMessagesProvider", () => ({ default: ({ children }) => children }));
vi.mock("@/lib/client-messages", () => ({ routeMessages: () => [] }));
vi.mock("@/lib/home-hero-image", () => ({ preloadHeroImage: () => {} }));
vi.mock("@/lib/top-categories", () => ({ siteTopCategoryList: async () => null }));

import HomePage from "@/app/[locale]/page.js";
import CategoriesPage from "@/app/[locale]/categories/page";
import CategoryPage from "@/app/[locale]/producers/[category]/page";
import RegionPage from "@/app/[locale]/producers/region/[region]/page";
import CellPage from "@/app/[locale]/producers/[category]/[region]/page";

/** `perCell` businesses in each category of each region. */
function world({ categories, regions, perCell }) {
  const cats = Array.from({ length: categories }, (_x, i) => ({ id: i + 1, slug: `cat-${i}`, name: `קטגוריה ${i}` }));
  const producers = cats.flatMap((category) =>
    REGION_KEYS.slice(0, regions).flatMap((region) =>
      Array.from({ length: perCell }, (_x, i) => {
        const name = `${category.slug}-${region}-${i}`;
        return contractRow(ProducerDetailSchema, { id: uuidFor(name), name, slug: name, city: regionCities(region)[0], categories: [category] });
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

/** reads = everything the page asks; lists = how many of them are business lists, the heavy ones. */
const PAGES = [
  { name: "home", render: () => HomePage(params()), reads: 12, lists: 4 },
  { name: "/categories", render: () => CategoriesPage(params()), reads: 2, lists: 1 },
  { name: "category page", render: () => CategoryPage(params({ category: "cat-0" })), reads: 4, lists: 3 },
  { name: "region page", render: () => RegionPage(params({ region: REGION_KEYS[0] })), reads: 4, lists: 3 },
  { name: "category in a region", render: () => CellPage(params({ category: "cat-0", region: REGION_KEYS[0] })), reads: 4, lists: 3 },
];

beforeEach(() => serverFetch.mockReset());

describe("reads of the server per page view", () => {
  it.each(PAGES)("$name: within $reads reads, $lists of them lists, in a small and in a large catalog", async ({ render, reads, lists }) => {
    const small = await readsOf(render, SMALL);
    const large = await readsOf(render, LARGE);
    expect(small.length, "the page read nothing: this test no longer sees its reads").toBeGreaterThan(1);
    expect(large.length, large.join("\n")).toBe(small.length);
    expect(large.length, large.join("\n")).toBeLessThanOrEqual(reads);
    expect(large.filter(isList).length, large.join("\n")).toBeLessThanOrEqual(lists);
  });
});
