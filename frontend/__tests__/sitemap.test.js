// MEH-803: guard that the dynamic sitemap never lists routes whose page
// sets robots:{index:false} — emitting a noindex URL here triggers Google
// Search Console "Submitted URL marked 'noindex'". The four offenders
// (/register, /login, /contact, /search — MEH-641 auth chrome / MEH-658
// utility) must stay OUT of the sitemap; their noindex directives stay in.
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/env", () => ({
  SITE_URL: "https://mehamakor.co.il",
  API_URL: "https://api.example.test",
}));

const cacheLife = vi.hoisted(() => vi.fn());
vi.mock("next/cache", async (original) => ({ ...(await original()), cacheLife }));

import sitemap from "@/app/sitemap";
import { getAllHubCounts, resetSupplyPauses } from "@/lib/listing-supply";

const BASE = "https://mehamakor.co.il";
const NOINDEX_PATHS = ["/register", "/login", "/contact"];

describe("sitemap noindex exclusion (MEH-803)", () => {
  beforeEach(() => {
    // No dynamic producers/events — isolates the static route set.
    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => [] });
  });

  it("excludes every noindex route, for both locales", async () => {
    const urls = (await sitemap()).map((e) => e.url);
    for (const p of NOINDEX_PATHS) {
      expect(urls).not.toContain(`${BASE}${p}`); // he (no prefix)
      expect(urls).not.toContain(`${BASE}/en${p}`); // en
    }
  });

  it("still lists the indexable static routes", async () => {
    const urls = (await sitemap()).map((e) => e.url);
    // /register/producer is distinct from /register and stays indexable.
    expect(urls).toContain(`${BASE}/register/producer`);
    expect(urls).toContain(`${BASE}/map`);
    expect(urls).toContain(`${BASE}/terms`);
    expect(urls).toContain(BASE); // home ("")
  });

  // MEH-2967: /join is the business landing page with real content (MEH-995).
  // It was never listed, so crawlers were offered only /register/producer,
  // whose server HTML is a loading placeholder.
  it("lists /join in both locales", async () => {
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls).toContain(`${BASE}/join`);
    expect(urls).toContain(`${BASE}/en/join`);
  });
});

describe("MEH-2461 — organizer pages in the sitemap", () => {
  // MEH-3638: an organizer page's main content is Hebrew, so it is listed once,
  // in Hebrew, with no hreflang pair (its /en twin is noindex).
  it("lists /organizers/{slug} once, in Hebrew, from GET /organizers, never under /producers", async () => {
    global.fetch = vi.fn((url) =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: async () =>
          String(url).endsWith("/organizers") ? [{ slug: "gelem", name: "שוק גלם" }] : [],
      }),
    );
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls).toContain(`${BASE}/organizers/gelem`);
    expect(urls).not.toContain(`${BASE}/en/organizers/gelem`);
    expect(urls.filter((u) => u.includes("gelem"))).toHaveLength(1);
  });

  it("control: GET /organizers down → no organizer URLs, sitemap still builds", async () => {
    global.fetch = vi.fn((url) =>
      String(url).endsWith("/organizers")
        ? Promise.reject(new Error("down"))
        : Promise.resolve({ ok: true, status: 200, json: async () => [] }),
    );
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls.some((u) => u.includes("/organizers/"))).toBe(false);
    expect(urls).toContain(BASE);
  });
});

// ---------------------------------------------------------------------------
// MEH-2787 — the producer walk: every approved business, not the first 100.
//
// DISCRIMINATION. Each case fails against the single-fetch version:
//   - one `GET /producers` with no limit/offset → "walks past 100" reds, because
//     only the first page's 100 businesses reach the sitemap;
//   - totalPages computed from 100 instead of 150 → "paginated index" reds;
//   - an unbounded Promise.all over the recipes fan-out → "never exceeds 10"
//     reds at a measured peak of 150;
//   - returning [] instead of null when page 1 fails → "API down" reds, since
//     a sitemap that lists zero businesses is not the same as one that omits
//     the section.
// ---------------------------------------------------------------------------
describe("MEH-2787 — the sitemap lists every approved business", () => {
  const PAGE = 100;

  /** `total` businesses served as pages of 100, like the real endpoint. */
  function mockCatalog(total, { recipesPerProducer = 0, onRecipeCall } = {}) {
    const all = Array.from({ length: total }, (_, i) => ({
      id: `id-${i}`,
      slug: `biz-${i}`,
    }));
    return vi.fn((url) => {
      const href = String(url);
      if (href.includes("/recipes")) {
        onRecipeCall?.();
        return new Promise((resolve) =>
          setTimeout(
            () =>
              resolve({
                ok: true,
                status: 200,
                json: async () =>
                  Array.from({ length: recipesPerProducer }, (_r, i) => ({ id: `r-${i}` })),
              }),
            0,
          ),
        );
      }
      if (href.includes("/producers?")) {
        const offset = Number(new URL(href).searchParams.get("offset") || 0);
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => all.slice(offset, offset + PAGE),
        });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => [] });
    });
  }

  // MEH-3638: business pages are Hebrew-only in the sitemap (no /en twin).
  it("walks past 100: 150 businesses → 150 Hebrew URLs, no /en twins", async () => {
    global.fetch = mockCatalog(150);
    const urls = (await sitemap()).map((e) => e.url);

    const he = urls.filter((u) => /^https:\/\/mehamakor\.co\.il\/biz-\d+$/.test(u));
    const en = urls.filter((u) => /^https:\/\/mehamakor\.co\.il\/en\/biz-\d+$/.test(u));
    expect(he).toHaveLength(150);
    expect(en).toHaveLength(0);
    // the 101st and the last are the ones a single fetch would have lost
    expect(urls).toContain(`${BASE}/biz-100`);
    expect(urls).toContain(`${BASE}/biz-149`);
    expect(urls).not.toContain(`${BASE}/en/biz-149`);
  });

  it("asks for pages with limit+offset, and stops on a short page", async () => {
    global.fetch = mockCatalog(150);
    await sitemap();
    // Only the catalog walk — the diet-landing block also calls /producers?,
    // with limit=1 per slug, and those are not part of this walk.
    const listCalls = global.fetch.mock.calls
      .map((call) => String(call[0]))
      .filter((u) => u.includes("/producers?sort=newest&limit=100"));
    expect(listCalls).toEqual([
      "https://api.example.test/producers?sort=newest&limit=100&offset=0",
      "https://api.example.test/producers?sort=newest&limit=100&offset=100",
    ]);
  });

  it("derives the paginated index from the FULL count (150 / 24 = 7 pages)", async () => {
    global.fetch = mockCatalog(150);
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls).toContain(`${BASE}/producers?page=7`);
    expect(urls).not.toContain(`${BASE}/producers?page=8`);
    // from the first 100 alone this would have stopped at 5
    expect(urls).toContain(`${BASE}/producers?page=6`);
  });

  it("the recipes fan-out never exceeds 10 requests in flight", async () => {
    let inFlight = 0;
    let peak = 0;
    const settle = [];
    global.fetch = vi.fn((url) => {
      const href = String(url);
      if (href.includes("/recipes")) {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        return new Promise((resolve) => {
          settle.push(() => {
            inFlight -= 1;
            resolve({ ok: true, status: 200, json: async () => [] });
          });
          setTimeout(() => settle.pop()?.(), 0);
        });
      }
      if (href.includes("/producers?")) {
        const offset = Number(new URL(href).searchParams.get("offset") || 0);
        const all = Array.from({ length: 150 }, (_x, i) => ({ id: `id-${i}`, slug: `biz-${i}` }));
        return Promise.resolve({ ok: true, status: 200, json: async () => all.slice(offset, offset + PAGE) });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => [] });
    });

    await sitemap();
    expect(peak).toBeGreaterThan(0); // control: the fan-out actually ran
    expect(peak).toBeLessThanOrEqual(10);
  });

  it("keeps each business's recipes attached to that business (input order)", async () => {
    global.fetch = vi.fn((url) => {
      const href = String(url);
      if (href.includes("/recipes")) {
        const slug = href.match(/producers\/([^/]+)\/recipes/)[1];
        // resolve out of order: later slugs finish first
        const delay = slug === "biz-0" ? 5 : 0;
        return new Promise((resolve) =>
          setTimeout(
            () => resolve({ ok: true, status: 200, json: async () => [{ id: `recipe-of-${slug}` }] }),
            delay,
          ),
        );
      }
      if (href.includes("/producers?")) {
        const offset = Number(new URL(href).searchParams.get("offset") || 0);
        const all = [{ id: "a", slug: "biz-0" }, { id: "b", slug: "biz-1" }];
        return Promise.resolve({ ok: true, status: 200, json: async () => all.slice(offset, offset + PAGE) });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => [] });
    });

    const urls = (await sitemap()).map((e) => e.url);
    expect(urls).toContain(`${BASE}/biz-0/recipes/recipe-of-biz-0`);
    expect(urls).toContain(`${BASE}/biz-1/recipes/recipe-of-biz-1`);
    expect(urls).not.toContain(`${BASE}/biz-0/recipes/recipe-of-biz-1`);
  });

  it("API down on page 1 → no producer URLs, and the sitemap still builds", async () => {
    global.fetch = vi.fn((url) =>
      String(url).includes("/producers?")
        ? Promise.resolve({ ok: false, status: 503, json: async () => ({}) })
        : Promise.resolve({ ok: true, status: 200, json: async () => [] }),
    );
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls.some((u) => /\/biz-\d+$/.test(u))).toBe(false);
    expect(urls).toContain(BASE); // the static routes still ship
    expect(urls).toContain(`${BASE}/map`);
  });

  it("API fails mid-walk → keeps the businesses it already has", async () => {
    global.fetch = vi.fn((url) => {
      const href = String(url);
      if (href.includes("/producers?")) {
        const offset = Number(new URL(href).searchParams.get("offset") || 0);
        if (offset > 0) return Promise.resolve({ ok: false, status: 500, json: async () => ({}) });
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () =>
            Array.from({ length: 100 }, (_x, i) => ({ id: `id-${i}`, slug: `biz-${i}` })),
        });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => [] });
    });
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls).toContain(`${BASE}/biz-0`);
    expect(urls).toContain(`${BASE}/biz-99`);
  });
});

// ---------------------------------------------------------------------------
// MEH-2790 — category x region landing pages in the sitemap.
//
// DISCRIMINATION:
//   - list a sub-threshold cell  → "only passing cells" reds
//   - drop the pruning           → "prunes before counting cells" reds
//   - throw instead of fail-open → "API error" reds
// ---------------------------------------------------------------------------
describe("MEH-2790 — region landing pages in the sitemap", () => {
  const CATS = [
    { id: 7, slug: "bread", name: "לחמים" },
    { id: 9, slug: "dairy", name: "גבינות" },
  ];

  /** `totalFor(url)` decides each X-Total-Count; categories are served too. */
  function mockCells(totalFor) {
    global.fetch = vi.fn((url) => {
      const href = String(url);
      if (href.includes("/categories")) {
        return Promise.resolve({ ok: true, status: 200, json: async () => CATS });
      }
      if (href.includes("/producers?") && href.includes("cities=")) {
        const total = totalFor(href);
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: new Headers({ "x-total-count": String(total) }),
          json: async () => [],
        });
      }
      if (href.includes("/producers?") && href.includes("category=")) {
        // the category prune call (no cities)
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: new Headers({ "x-total-count": "50" }),
          json: async () => [],
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: new Headers({ "x-total-count": "0" }),
        json: async () => [],
      });
    });
  }

  it("lists only cells that pass the threshold, in both locales", async () => {
    // Three call shapes reach this mock, and they are NOT the same question:
    //   cities only              → the region prune ("anything in Haifa?")
    //   category only            → the category prune (handled in mockCells)
    //   category + cities        → the cell itself
    // The region prune must pass for haifa, or no haifa cell is ever counted.
    mockCells((href) => {
      const isHaifa = href.includes(encodeURIComponent("חיפה"));
      if (!href.includes("category=")) return isHaifa ? 40 : 1; // region prune
      return href.includes("category=7") && isHaifa ? 9 : 1; // the cell
    });
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls).toContain(`${BASE}/producers/bread/haifa`);
    expect(urls).toContain(`${BASE}/en/producers/bread/haifa`);
    // a sub-threshold cell must never be listed — it 404s
    expect(urls).not.toContain(`${BASE}/producers/dairy/haifa`);
    expect(urls).not.toContain(`${BASE}/producers/bread/north`);
  });

  it("prunes on the same endpoint, never on /producers/cities", async () => {
    mockCells(() => 0);
    await sitemap();
    const calls = global.fetch.mock.calls.map((c) => String(c[0]));
    // the ticket's prescribed prune is NOT an upper bound of this filter —
    // /producers/cities groups by Producer.city and misses location rows.
    expect(calls.some((u) => u.includes("/producers/cities"))).toBe(false);
  });

  it("API error → no region entries, rest of the sitemap intact", async () => {
    global.fetch = vi.fn((url) => {
      const href = String(url);
      if (href.includes("/categories")) {
        return Promise.resolve({ ok: false, status: 500, json: async () => ({}) });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: new Headers({ "x-total-count": "0" }),
        json: async () => [],
      });
    });
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls.some((u) => /\/producers\/[a-z]+\/[a-z_]+$/.test(u))).toBe(false);
    expect(urls).toContain(BASE);
    expect(urls).toContain(`${BASE}/map`);
  });
});

describe("MEH-0000: /producers survives a backend that is down at build time", () => {
  // The whole producer block in app/sitemap.js sits INSIDE the success arm of
  // fetchAllProducers. Before this fix, /producers was emitted only there as
  // "page 1", so a slow or failing backend at build time dropped the business
  // index from the sitemap — silently, with no error and no red.
  it("lists /producers in both locales even when every fetch fails", async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error("backend down"));
    const urls = (await sitemap()).map((e) => e.url);
    // The control: a sitemap that came back empty would satisfy any
    // "does not contain" assertion, and would make this one vacuous too if it
    // were phrased as a negative. Assert it is populated first.
    expect(urls.length).toBeGreaterThan(10);
    expect(urls).toContain(`${BASE}/producers`);
    expect(urls).toContain(`${BASE}/en/producers`);
  });

  it("does not list /producers twice when the backend is up", async () => {
    // Page 1 is the static entry; the paginated branch now starts at 2. With
    // 30 businesses (PER_PAGE 24) there are two pages, so this would catch a
    // regression that re-emitted page 1.
    const many = Array.from({ length: 30 }, (_, i) => ({ id: `id-${i}`, slug: `biz-${i}` }));
    let call = 0;
    global.fetch = vi.fn().mockImplementation(async () => ({
      ok: true,
      json: async () => (call++ === 0 ? many : []),
    }));
    const urls = (await sitemap()).map((e) => e.url);
    const exact = urls.filter((u) => u === `${BASE}/producers`);
    expect(exact).toHaveLength(1);
  });
});

// MEH-3638: Google's multilingual guide — the hreflang pair stays on pages
// that are really translated (static pages), and every <loc> is URL-escaped.
describe("MEH-3638 — sitemap follows Google's multilingual + sitemap rules", () => {
  const hebrewOrganizer = "פרדס-בית-הראשונים";
  const stubWith = (organizers, producers = []) => {
    global.fetch = vi.fn((url) =>
      Promise.resolve({
        ok: true,
        status: 200,
        headers: { get: () => "0" },
        json: async () => {
          const u = String(url);
          if (u.endsWith("/organizers")) return organizers;
          if (u.includes("/producers?sort=newest&limit=100")) return producers;
          return [];
        },
      }),
    );
  };

  it("a Hebrew organizer slug is percent-encoded in <loc>", async () => {
    stubWith([{ slug: hebrewOrganizer }]);
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls).toContain(`${BASE}/organizers/${encodeURIComponent(hebrewOrganizer)}`);
    expect(urls.some((u) => /[\u0590-\u05FF]/.test(u))).toBe(false);
  });

  it("an already-encoded slug is not encoded twice", async () => {
    stubWith([{ slug: encodeURIComponent(hebrewOrganizer) }]);
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls).toContain(`${BASE}/organizers/${encodeURIComponent(hebrewOrganizer)}`);
    expect(urls.some((u) => u.includes("%25"))).toBe(false);
  });

  it("a business entry carries no hreflang; a static page keeps both languages", async () => {
    stubWith([], [{ id: "p1", slug: "biz-1", name: "עסק" }]);
    const list = await sitemap();
    const biz = list.find((e) => e.url === `${BASE}/biz-1`);
    expect(biz).toBeDefined();
    expect(biz.alternates).toBeUndefined();
    const map = list.find((e) => e.url === `${BASE}/map`);
    expect(map.alternates.languages).toEqual({ "he-IL": `${BASE}/map`, en: `${BASE}/en/map` });
    expect(list.map((e) => e.url)).toContain(`${BASE}/en/map`);
  });

  it("no entry claims a lastModified it cannot know", async () => {
    stubWith([{ slug: "gelem" }], [{ id: "p1", slug: "biz-1", name: "עסק" }]);
    const list = await sitemap();
    expect(list.length).toBeGreaterThan(0);
    expect(list.filter((e) => "lastModified" in e)).toEqual([]);
  });

  // A business whose row carries a real edit time gets <lastmod> from it
  // (Bing recrawls by lastmod); one never edited, or with a broken value,
  // gets none — the rule of the test above still holds for it.
  it("a business with updated_at gets that lastModified, and only it", async () => {
    stubWith(
      [],
      [
        { id: "p1", slug: "edited", name: "עסק", updated_at: "2026-12-01T10:00:00+00:00" },
        { id: "p2", slug: "never-edited", name: "עסק", updated_at: null },
        { id: "p3", slug: "broken", name: "עסק", updated_at: "not-a-date" },
      ],
    );
    const list = await sitemap();
    const edited = list.find((e) => e.url === `${BASE}/edited`);
    expect(edited.lastModified).toEqual(new Date("2026-12-01T10:00:00Z"));
    expect("lastModified" in list.find((e) => e.url === `${BASE}/never-edited`)).toBe(false);
    expect("lastModified" in list.find((e) => e.url === `${BASE}/broken`)).toBe(false);
    expect(list.filter((e) => "lastModified" in e).map((e) => e.url)).toEqual([`${BASE}/edited`]);
  });
});

describe("MEH-4735 — a /join/for/<type> page that is noindex is not in the sitemap", () => {
  const CATEGORIES = [{ id: 1, slug: "bread" }, { id: 2, slug: "cakes-desserts" }];
  const rows = (n) => Array.from({ length: n }, (_v, i) => ({ id: i + 1, name: `biz ${i}`, slug: `biz-${i}`, logo_url: "https://res.cloudinary.com/x/logo.png" }));
  /** Two bakeries (under the minimum of 3), three cake makers. */
  const api = (categories) => (url) => {
    const u = String(url);
    if (u.endsWith("/categories")) return categories();
    const listed = u.includes("category=1&limit=24") ? rows(2) : u.includes("category=2&limit=24") ? rows(3) : [];
    return Promise.resolve({ ok: true, status: 200, headers: new Headers(), json: async () => listed });
  };
  const okCategories = () => Promise.resolve({ ok: true, status: 200, headers: new Headers(), json: async () => CATEGORIES });

  it("lists the type with three businesses, in both locales, and not the one with two", async () => {
    global.fetch = vi.fn(api(okCategories));
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls).toContain(`${BASE}/join/for/cakes`);
    expect(urls).toContain(`${BASE}/en/join/for/cakes`);
    expect(urls).not.toContain(`${BASE}/join/for/bakery`);
    expect(urls).not.toContain(`${BASE}/en/join/for/bakery`);
  });

  it("keeps every type when the read fails, as the page itself does", async () => {
    global.fetch = vi.fn(api(() => Promise.reject(new Error("down"))));
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls.filter((u) => u.startsWith(`${BASE}/join/for/`))).toHaveLength(7);
  });
});

// 28/12/2026: the reads run one after another, each with its own 8 s limit. A slow
// API added up past what Next allows a cached function, and the build failed.
describe("a slow API: all the reads share one clock", () => {
  // Answers every read until the first one `isSlow` picks; that one hangs until
  // the shared clock runs out. A read that ignores the clock hangs the test.
  async function sitemapWhenSlow(isSlow, { phase = "phase-production-build", hang = false } = {}) {
    vi.stubEnv("NEXT_PHASE", phase);
    resetSupplyPauses(); // an earlier case may have paused the feed that hangs here
    const budget = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(budget.signal);
    global.fetch = vi.fn((url, init) => {
      if (init.signal.aborted) return Promise.reject(init.signal.reason);
      const u = String(url);
      if (isSlow(u)) {
        return new Promise((_resolve, reject) => {
          // `hang`: Next refreshes a stale stored answer without the signal.
          if (!hang) init.signal.addEventListener("abort", () => reject(init.signal.reason));
          budget.abort();
        });
      }
      const rows = u.includes("/producers?sort=")
        ? Array.from({ length: 100 }, (_, i) => ({ id: `b${i}`, slug: `meshek-${i}` }))
        : [];
      return Promise.resolve({ ok: true, status: 200, headers: new Headers(), json: async () => rows });
    });
    try {
      const urls = (await sitemap()).map((entry) => entry.url);
      expect(timeout.mock.calls[0][0]).toBeLessThan(50_000);
      expect(budget.signal.aborted, "the slow read was never reached").toBe(true);
      return urls;
    } finally {
      timeout.mockRestore();
      vi.unstubAllEnvs();
    }
  }
  const listing = (offset) => (u) => u.includes("/producers?sort=") && u.endsWith(`offset=${offset}`);

  // 30/12/2026: batch 8679. The answer was in the build's restored cache, stale.
  it.each([
    ["the /join food types", (u) => u.endsWith("/categories")],
    ["the hub counts", (u) => u.endsWith("/experiences/count")],
    ["the first page of businesses", listing(0)],
    ["the events", (u) => u.endsWith("/events")],
  ])("a read of %s that ignores the clock does not hold the sitemap", async (_name, isSlow) => {
    expect(await sitemapWhenSlow(isSlow, { hang: true })).toContain(`${BASE}/map`);
  });

  // Else the cut sitemap of a slow build is what Google gets for an hour.
  it("a build that ran out of time is refreshed after a minute, a full one after an hour", async () => {
    cacheLife.mockClear();
    await sitemapWhenSlow(listing(0));
    expect(cacheLife.mock.calls).toEqual([["hours"], [{ revalidate: 60 }]]);

    cacheLife.mockClear();
    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => [] });
    await sitemap();
    expect(cacheLife.mock.calls).toEqual([["hours"]]);
  });

  it("on the live site it throws, so the last full sitemap stays", async () => {
    await expect(sitemapWhenSlow(listing(0), { phase: "" })).rejects.toThrow("ran out of time");
  });

  it.each([
    ["the /join food types", (u) => u.endsWith("/categories")],
    ["the hub counts", (u) => u.endsWith("/experiences/count")],
    ["the first page of businesses", listing(0)],
  ])("stuck on %s: the fixed pages are listed, and no business", async (_name, isSlow) => {
    const urls = await sitemapWhenSlow(isSlow);
    expect(urls).toContain(BASE);
    expect(urls).toContain(`${BASE}/map`);
    expect(urls.some((u) => /meshek-\d/.test(u))).toBe(false);
  });

  it.each([
    ["the second page of businesses", listing(100)],
    ["the first recipes", (u) => u.endsWith("/recipes")],
  ])("stuck on %s: the businesses already read are listed", async (_name, isSlow) => {
    const urls = await sitemapWhenSlow(isSlow);
    expect(urls).toContain(BASE);
    expect(urls).toContain(`${BASE}/meshek-0`);
    expect(urls).toContain(`${BASE}/meshek-99`);
  });

  it("running out of time does not pause the hub feeds for the pages that read them next", async () => {
    await sitemapWhenSlow((u) => u.endsWith("/experiences/count"));
    global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ count: 3 }) });
    expect((await getAllHubCounts()).experiences).toBe(3);
  });
});
