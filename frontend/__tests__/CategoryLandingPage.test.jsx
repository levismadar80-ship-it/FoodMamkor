/**
 * MEH-4406 — the category page (/producers/[category]) and the region page
 * (/producers/region/[region]).
 *
 * What can fail silently, so each gets an assertion:
 *   1. THE GATE: under REGION_PAGE_MIN businesses is a real 404, from
 *      generateMetadata too (pre-streaming, MEH-1045).
 *   2. MEH-1754: a 5xx or an absent X-Total-Count THROWS, never 404s.
 *   3. Chips point only at pages that pass their own gate.
 *   4. The reserved segments (diet, holiday, region) never resolve here.
 *   5. The JSON-LD lists the rendered businesses at locale-correct URLs.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/env", () => ({
  SITE_URL: "https://mehamakor.co.il",
  API_URL: "https://api.example.test",
}));

const serverFetch = vi.fn();
vi.mock("@/lib/server-fetch", () => ({
  serverFetch: (...args) => serverFetch(...args),
}));

class NotFoundError extends Error {}
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new NotFoundError("NEXT_NOT_FOUND");
  },
}));

vi.mock("@/lib/rating-sort-source", () => ({ fetchRatingSortEnabled: async () => false }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ children }) => children }));
vi.mock("@/components/landing/LandingListingPage", () => ({ default: () => null }));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async () => {
    const t = (key, params) => (params ? `${key}:${Object.values(params).join("|")}` : `t:${key}`);
    t.has = () => false;
    return t;
  },
}));

import CategoryLandingPage, {
  generateMetadata as categoryMetadata,
} from "@/app/[locale]/producers/[category]/page";
import RegionOnlyLandingPage, {
  generateMetadata as regionMetadata,
} from "@/app/[locale]/producers/region/[region]/page";
import { buildCategoryGroups } from "@/lib/categories-page";
import { categoryTotals } from "@/lib/landing-listing";
import { REGION_PAGE_MIN, RESERVED_CATEGORY_SLUGS } from "@/lib/region-pages";

const CAKES = { id: 3, slug: "cakes-desserts", name: "עוגות וקינוחים" };
const FRUIT = { id: 7, slug: "fruit", name: "פירות" };
const HONEY = { id: 9, slug: "honey", name: "דבש" };
const CAT_PARAMS = { category: "cakes-desserts", locale: "he" };
const REGION_PARAMS = { region: "sharon", locale: "he" };
const SHARON_TOWN = encodeURIComponent("רעננה");

const ok = (body, total) => ({
  ok: true,
  status: 200,
  statusText: "OK",
  headers: { get: (h) => (total !== undefined && h.toLowerCase() === "x-total-count" ? String(total) : null) },
  json: async () => body,
});
const fail = (status) => ({ ok: false, status, statusText: "Err", headers: { get: () => null }, json: async () => ({}) });
const rows = (n) => Array.from({ length: n }, (_x, i) => ({ id: `p-${i}`, name: `עסק ${i}`, slug: `biz-${i}` }));

/** `n` businesses of a catalog, in these categories and this town. */
const inCatalog = (n, cats, city) => rows(n).map((row) => ({ ...row, categories: cats.map(({ id }) => ({ id })), city }));
const isCatalog = (href) => href.includes("sort=newest&limit=100");

/**
 * categories → [CAKES, FRUIT, HONEY]; every read of /producers → `total(url)`
 * (a number or a raw response). The catalog read answers with that many
 * businesses, all in every category and in the Sharon, unless `catalog` says.
 */
function route(total, cats = [CAKES, FRUIT, HONEY], catalog = undefined) {
  serverFetch.mockImplementation((url) => {
    const href = String(url);
    if (href.includes("/categories")) return Promise.resolve(ok(cats));
    if (isCatalog(href) && catalog) return Promise.resolve(Array.isArray(catalog) ? ok(catalog) : catalog);
    const t = total(href);
    if (t && typeof t === "object") return Promise.resolve(t);
    if (isCatalog(href)) return Promise.resolve(ok(inCatalog(t, cats, "רעננה")));
    return Promise.resolve(ok(rows(Math.min(t, 24)), t));
  });
}

const chipLinks = (ui, testId) => ui.props.chipGroups.find((g) => g.testId === testId).links;

beforeEach(() => serverFetch.mockReset());

describe("category page: the gate", () => {
  it(`renders at exactly ${REGION_PAGE_MIN} and 404s at one below`, async () => {
    route(() => REGION_PAGE_MIN);
    expect(await CategoryLandingPage({ params: Promise.resolve(CAT_PARAMS) })).toBeTruthy();
    route(() => REGION_PAGE_MIN - 1);
    await expect(CategoryLandingPage({ params: Promise.resolve(CAT_PARAMS) })).rejects.toBeInstanceOf(NotFoundError);
    await expect(categoryMetadata({ params: Promise.resolve(CAT_PARAMS) })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("404s an unknown slug, and every reserved segment even when a category carries it", async () => {
    expect(RESERVED_CATEGORY_SLUGS).toEqual(expect.arrayContaining(["diet", "holiday", "region"]));
    route(() => 50, [CAKES, { id: 1, slug: "region", name: "x" }]);
    await expect(
      CategoryLandingPage({ params: Promise.resolve({ ...CAT_PARAMS, category: "region" }) }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      CategoryLandingPage({ params: Promise.resolve({ ...CAT_PARAMS, category: "no-such" }) }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("directory and route share the 5-business gate when the first-page cache differs", async () => {
    // The lean count remains cached at 5 while the 24-row listing is fresh at
    // 4. The rendered cards must use the listing, not the cached count rows.
    route((url) => url.includes("limit=24") ? REGION_PAGE_MIN - 1 : REGION_PAGE_MIN, [CAKES]);
    const totals = await categoryTotals([CAKES], { directory: true });
    expect(buildCategoryGroups([CAKES], totals)[0].tiles[0].href).toBe("/producers/cakes-desserts");
    const ui = await CategoryLandingPage({ params: Promise.resolve(CAT_PARAMS) });
    expect(ui.props.items).toHaveLength(REGION_PAGE_MIN - 1);
    expect(await categoryMetadata({ params: Promise.resolve(CAT_PARAMS) })).toBeTruthy();

    // On a fresh shared count under the threshold, the directory falls back
    // to the filter list, and neither route nor metadata keeps an SEO page.
    route((url) => url.includes("limit=24") ? REGION_PAGE_MIN : REGION_PAGE_MIN - 1, [CAKES]);
    const refreshed = await categoryTotals([CAKES], { directory: true });
    expect(buildCategoryGroups([CAKES], refreshed)[0].tiles[0].href).toBe("/producers?category=3");
    await expect(CategoryLandingPage({ params: Promise.resolve(CAT_PARAMS) })).rejects.toBeInstanceOf(NotFoundError);
    await expect(categoryMetadata({ params: Promise.resolve(CAT_PARAMS) })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("asks the whole country: category only, no cities", async () => {
    route(() => 10);
    await CategoryLandingPage({ params: Promise.resolve(CAT_PARAMS) });
    const own = serverFetch.mock.calls.map((c) => String(c[0])).find((u) => u.includes("limit=24"));
    expect(own).toContain("category=3");
    expect(own).not.toContain("cities=");
  });
});

describe("region page: the gate", () => {
  it(`renders at exactly ${REGION_PAGE_MIN}, 404s below it and for an unknown key`, async () => {
    route(() => REGION_PAGE_MIN);
    expect(await RegionOnlyLandingPage({ params: Promise.resolve(REGION_PARAMS) })).toBeTruthy();
    route(() => REGION_PAGE_MIN - 1);
    await expect(RegionOnlyLandingPage({ params: Promise.resolve(REGION_PARAMS) })).rejects.toBeInstanceOf(NotFoundError);
    await expect(regionMetadata({ params: Promise.resolve(REGION_PARAMS) })).rejects.toBeInstanceOf(NotFoundError);
    route(() => 50);
    await expect(
      RegionOnlyLandingPage({ params: Promise.resolve({ ...REGION_PARAMS, region: "atlantis" }) }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("asks for businesses located in the region's towns, with no category", async () => {
    route(() => 8);
    await RegionOnlyLandingPage({ params: Promise.resolve(REGION_PARAMS) });
    const own = serverFetch.mock.calls.map((c) => String(c[0])).find((u) => u.includes("limit=24"));
    expect(own).toContain(`cities=${SHARON_TOWN}`);
    expect(own).not.toContain("category=");
  });
});

describe("MEH-1754: a wobble is never a 404", () => {
  it("category: throws when the catalog that gates it was not read, or is not a list", async () => {
    for (const answer of [fail(503), ok({ detail: "x" })]) {
      route(() => 8, undefined, answer);
      const error = await CategoryLandingPage({ params: Promise.resolve(CAT_PARAMS) }).catch((e) => e);
      expect(error).not.toBeInstanceOf(NotFoundError);
      expect(error.status).toBe(502);
    }
  });

  for (const [name, Page, params] of [
    ["category", CategoryLandingPage, CAT_PARAMS],
    ["region", RegionOnlyLandingPage, REGION_PARAMS],
  ]) {
    it(`${name}: throws when its own list is a 5xx or has no X-Total-Count`, async () => {
      const whole = inCatalog(8, [CAKES], "רעננה");
      route(() => fail(503), undefined, whole);
      const e1 = await Page({ params: Promise.resolve(params) }).catch((e) => e);
      expect(e1).not.toBeInstanceOf(NotFoundError);
      expect(e1.status).toBe(503);
      route(() => ok([], undefined), undefined, whole);
      const e2 = await Page({ params: Promise.resolve(params) }).catch((e) => e);
      expect(e2).not.toBeInstanceOf(NotFoundError);
      expect(e2.status).toBe(502);
    });
  }
});

describe("chips point only at pages that pass", () => {
  // Cakes: 6 in the Sharon, 1 in Haifa. Fruit: 8, spread. Honey: 3.
  const CATALOG = [
    ...inCatalog(6, [CAKES], "רעננה"),
    ...inCatalog(1, [CAKES], "חיפה"),
    ...inCatalog(4, [FRUIT], "חיפה"),
    ...inCatalog(4, [FRUIT], "תל אביב"),
    ...inCatalog(3, [HONEY], "חיפה"),
  ];

  it("category page: regions whose cell passes, categories whose national page passes", async () => {
    route(() => 7, undefined, CATALOG);
    const ui = await CategoryLandingPage({ params: Promise.resolve(CAT_PARAMS) });
    expect(chipLinks(ui, "category-chips-regions").map((l) => l.href)).toEqual(["/producers/cakes-desserts/sharon"]);
    // MEH-4615: the row ends with «כל הקטגוריות», a page that always answers 200.
    expect(chipLinks(ui, "category-chips-categories").map((l) => l.href)).toEqual(["/producers/fruit", "/categories"]);
  });

  it("region page: its passing cells and the other passing regions", async () => {
    route(() => 6, undefined, CATALOG);
    const ui = await RegionOnlyLandingPage({ params: Promise.resolve(REGION_PARAMS) });
    expect(chipLinks(ui, "region-only-chips-categories").map((l) => l.href)).toEqual(["/producers/cakes-desserts/sharon"]);
    // Haifa has 8; Tel Aviv has 4, one under the gate.
    expect(chipLinks(ui, "region-only-chips-regions").map((l) => l.href)).toEqual(["/producers/region/haifa"]);
  });

  it("region page: an unread catalog drops the chips, the page still renders", async () => {
    route(() => 8, undefined, fail(500));
    const ui = await RegionOnlyLandingPage({ params: Promise.resolve(REGION_PARAMS) });
    expect(chipLinks(ui, "region-only-chips-categories")).toEqual([]);
    expect(chipLinks(ui, "region-only-chips-regions")).toEqual([]);
    expect(ui.props.items).toHaveLength(8);
  });

  it("region page: a failed category list drops only the category chips, the page still renders", async () => {
    route(() => 8, undefined, CATALOG);
    const base = serverFetch.getMockImplementation();
    serverFetch.mockImplementation((url) =>
      String(url).includes("/categories") ? Promise.resolve(fail(503)) : base(url),
    );
    const ui = await RegionOnlyLandingPage({ params: Promise.resolve(REGION_PARAMS) });
    expect(chipLinks(ui, "region-only-chips-categories")).toEqual([]);
    expect(ui.props.items).toHaveLength(8);
  });
});

describe("JSON-LD", () => {
  it("lists the rendered businesses at locale-correct URLs, with a breadcrumb", async () => {
    route(() => 6);
    const ui = await CategoryLandingPage({ params: Promise.resolve({ ...CAT_PARAMS, locale: "en" }) });
    const graph = ui.props.jsonLd["@graph"];
    const list = graph.find((n) => n["@type"] === "ItemList");
    expect(list.numberOfItems).toBe(6);
    expect(list.itemListElement[0].url).toBe("https://mehamakor.co.il/en/biz-0");
    expect(list["@id"]).toBe("https://mehamakor.co.il/en/producers/cakes-desserts#itemlist");
    expect(graph.some((n) => n["@type"] === "BreadcrumbList")).toBe(true);
  });
});
