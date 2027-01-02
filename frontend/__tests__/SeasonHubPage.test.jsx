/**
 * MEH-4406 — the season hub (/producers/season).
 *
 * Held here:
 *   1. The businesses in season are the backend's answer to ?in_season=true,
 *      drawn as cards; zero → the empty line with a link to all businesses.
 *   2. MEH-1754: a backend fault on the listing THROWS (never "none in season").
 *   3. The recipes block is optional: a failed read hides it, not the page.
 *   4. Every holiday is listed, nearest first, by its next date; one with no
 *      page (Pesach) is a name and a date with no link.
 *   5. The nearest holiday is a row of three or more businesses that fit it,
 *      none of them already above; otherwise (fewer, a failed read, Pesach) it
 *      is its name and date, large.
 *   6. The middleware never sends /producers/season to the category check.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { formatDate } from "@/lib/format-date";

vi.mock("@/lib/env", () => ({ SITE_URL: "https://mehamakor.co.il", API_URL: "https://api.example.test" }));
const clock = vi.hoisted(() => ({ today: "2026-12-04" }));
const serverFetch = vi.fn();
vi.mock("@/lib/server-fetch", () => ({ serverFetch: (...args) => serverFetch(...args) }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/israel-date", async (importOriginal) => ({
  ...(await importOriginal()),
  israelToday: () => clock.today,
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }) => <a href={href}>{children}</a>,
}));
vi.mock("@/components/ProducerCard", () => ({
  default: ({ producer, statedBadges }) => <div data-testid="card" data-stated={String(statedBadges)}>{producer.name}</div>,
}));
vi.mock("@/components/public/RecipeCard", () => ({
  default: ({ recipe }) => <div data-testid="recipe">{recipe.title}</div>,
}));
vi.mock("@/components/Breadcrumb", () => ({ default: () => null }));
vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async ({ namespace }) => {
    const t = (key, p) => `${namespace}.${key}${p ? JSON.stringify(p) : ""}`;
    t.has = () => true;
    return t;
  },
}));

import SeasonHubPage, { generateMetadata } from "@/app/[locale]/producers/season/page";
import { SEASON_BADGES } from "@/lib/badges";
import { ProducerDetailSchema } from "@/lib/schemas";
import { contractRow, uuidFor } from "./helpers/contract-row";
import { holidayPages, holidaysByNextDate } from "@/lib/holiday-pages";

const fruit = (name, extra = {}) =>
  contractRow(ProducerDetailSchema, { id: uuidFor(name), name, slug: name, categories: [{ id: 7, name: "פירות", slug: "fruit" }], ...extra });
const producer = (i) => ({ id: `p${i}`, name: `עסק ${i}`, slug: `biz-${i}`, in_season: true });

function backend({ total = 0, listingOk = true, recipes = [], recipesOk = true, category = [], text = [], shelfOk = true, season = null } = {}) {
  serverFetch.mockImplementation(async (url) => {
    if (url.includes("/recipes/in-season")) {
      if (!recipesOk) throw new Error("down");
      return { ok: true, status: 200, json: async () => recipes };
    }
    if (url.endsWith("/categories") || !url.includes("in_season=true")) {
      if (!shelfOk) throw new Error("down");
      const rows = url.endsWith("/categories")
        ? [{ id: 7, slug: "fruit" }, { id: 8, slug: "oil" }]
        : url.includes("category=7") ? category : url.includes("q=") ? text : [];
      return { ok: true, status: 200, json: async () => rows };
    }
    return {
      ok: listingOk,
      status: listingOk ? 200 : 503,
      headers: { get: (h) => (h.toLowerCase() === "x-total-count" ? String(total) : null) },
      json: async () => {
        if (season) return season;
        const offset = Number(new URL(url).searchParams.get("offset"));
        return Array.from({ length: Math.max(0, Math.min(total - offset, 24)) }, (_, i) => producer(offset + i + 1));
      },
    };
  });
}

const params = { params: Promise.resolve({ locale: "he" }) };
const render = async (query = {}) =>
  renderToStaticMarkup(await SeasonHubPage({ ...params, searchParams: Promise.resolve(query) }));
const count = (html, id) => (html.match(new RegExp(`data-testid="${id}"`, "g")) || []).length;

beforeEach(() => {
  clock.today = "2026-12-04";
  serverFetch.mockReset();
});

describe("season hub", () => {
  it("draws one card per business in season, and says how many are left out", async () => {
    backend({ total: 30 });
    const html = await render();
    expect(count(html, "card")).toBe(24);
    expect(html).toMatch(/holiday_pages.showing{&quot;shown&quot;:24,&quot;total&quot;:30}/);
    expect(count(html, "season-empty")).toBe(0);
  });

  it("does not repeat its own title: no season badge on a card, the second heading only for screen readers", async () => {
    backend({ total: 2 });
    const view = await render();
    expect(count(view, "card")).toBe(2);
    expect(view.match(new RegExp(`data-stated="${SEASON_BADGES}"`, "g"))).toHaveLength(2);
    expect(view).toMatch(/<h2[^>]*id="season-businesses"[^>]*class="[^"]*sr-only|<h2[^>]*class="[^"]*sr-only[^"]*"[^>]*id="season-businesses"/);
  });

  it("more than one page: page 1 links to page 2, page 2 reads offset 24 and links back", async () => {
    backend({ total: 30 });
    const first = await render();
    expect(first).toContain('href="/producers/season?page=2"');
    expect(first).not.toContain("common.pagination.prev");
    const second = await render({ page: "2" });
    expect(serverFetch.mock.calls.some(([u]) => u.includes("offset=24"))).toBe(true);
    expect(count(second, "card")).toBe(6);
    expect(second).toContain('href="/producers/season"');
    expect(second).not.toContain("common.pagination.next");
  });

  it("one page only → no pager; a page past the end is a 404, not an empty season", async () => {
    backend({ total: 5 });
    expect(count(await render(), "season-pager")).toBe(0);
    await expect(render({ page: "3" })).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404/);
  });

  it("zero in season → the empty line with a link to every business, no grid", async () => {
    backend({ total: 0 });
    const html = await render();
    expect(count(html, "season-empty")).toBe(1);
    expect(count(html, "season-grid")).toBe(0);
    expect(html).toContain('href="/producers"');
  });

  it("one business → one card and no 'showing' line", async () => {
    backend({ total: 1 });
    const html = await render();
    expect(count(html, "card")).toBe(1);
    expect(html).not.toContain("holiday_pages.showing");
  });

  it("a backend fault on the listing throws (MEH-1754)", async () => {
    backend({ listingOk: false });
    await expect(render()).rejects.toThrow(/listing failed/);
  });

  it("recipes: drawn when the read answers, hidden when it fails", async () => {
    backend({ total: 2, recipes: [{ id: 1, title: "עוגת דבש", producer_slug: "a", producer_name: "א" }] });
    expect(count(await render(), "recipe")).toBe(1);
    backend({ total: 2, recipesOk: false });
    const html = await render();
    expect(count(html, "season-recipes")).toBe(0);
    expect(count(html, "card")).toBe(2);
  });

  it("lists every holiday, nearest first, and links the owners' guide", async () => {
    backend({ total: 0 });
    const html = await render();
    const order = holidaysByNextDate("2026-12-04");
    expect(order.map((h) => h.key)).toEqual(["chanuka", "tu_bishvat", "purim", "pesach", "shavuot", "rosh_hashana", "sukkot"]);
    const positions = order.map((h) => html.indexOf(`holidays.${h.key}.name`));
    expect(positions.every((p) => p > 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    for (const { slug } of holidayPages()) expect(html).toContain(`href="/producers/holiday/${slug}"`);
    expect(html).toContain('href="/about/for-businesses/guides/seasonal-calendar"');
  });

  it("Pesach has no page: its name and date, and no link", async () => {
    backend({ total: 0 });
    const view = await render();
    const row = view.slice(view.lastIndexOf("<li", view.indexOf("holidays.pesach.name"))).split("</li>")[0];
    expect(row).toContain("22 ");
    expect(row).toContain("2027");
    expect(row).not.toContain("<a");
    expect(row).not.toContain("<svg");
    expect(view).not.toContain("/producers/holiday/pesach");
  });

  it("when Pesach is the nearest holiday it is drawn large, still with no link", async () => {
    clock.today = "2027-04-01";
    backend({ total: 0 });
    const view = await render();
    const next = view.slice(view.indexOf('data-testid="season-next-holiday"')).split("<ul")[0];
    expect(next).toContain("holidays.pesach.name");
    expect(next).not.toContain("<svg");
    expect(view).not.toContain("/producers/holiday/pesach");
  });

  describe("the nearest holiday's businesses", () => {
    const shelfOf = (view) => view.split('data-testid="season-holiday-shelf"')[1]?.split("</section>")[0];
    const names = (n) => Array.from({ length: n }, (_, i) => fruit(`f${i}`));
    /** The nearest holiday drawn large at the head of the list. */
    const large = (view) => view.split('data-testid="season-holidays"')[1].split("<ul")[0];
    beforeEach(() => { clock.today = "2026-12-29"; });

    it.each([[3, 3], [9, 5]])("%i that fit → a row of %i, its date and the link to the holiday's page", async (n, drawn) => {
      backend({ total: 2, category: names(n) });
      const view = await render();
      const shelf = shelfOf(view);
      expect(count(shelf, "card")).toBe(drawn);
      expect(shelf).toContain("holidays.tu_bishvat.shelf_heading");
      expect(shelf).toContain(formatDate("2027-01-23", "he", "longYear"));
      expect(shelf).toContain('href="/producers/holiday/tu-bishvat"');
      // The holiday is said once; the list goes on from the next one.
      expect(view.split('data-testid="season-holidays"')[1]).not.toContain("holidays.tu_bishvat.name");
      expect(view).toContain("holidays.purim.name");
    });

    it.each([0, 1, 2])("%i that fit → no row, the holiday is large with its date", async (n) => {
      backend({ total: 2, category: names(n) });
      const view = await render();
      expect(shelfOf(view)).toBeUndefined();
      expect(large(view)).toContain("holidays.tu_bishvat.name");
    });

    it("a business already above is not repeated, and the next one takes its place", async () => {
      const all = names(7);
      backend({ total: 2, season: all.slice(0, 2), category: all });
      const shelf = shelfOf(await render());
      expect(count(shelf, "card")).toBe(5);
      expect(shelf).not.toContain(">f0<");
      expect(shelf).not.toContain(">f1<");
      expect(shelf).toContain(">f6<");
    });

    it("filled from the free text: the link is the category's list, not a thin page", async () => {
      backend({ total: 0, category: names(1), text: ["a", "b"].map((x) => fruit(x, { description: "פירות יבשים" })) });
      const shelf = shelfOf(await render());
      expect(count(shelf, "card")).toBe(3);
      expect(shelf).toContain('href="/producers?category=7"');
    });

    it("a failed read leaves the page, with the holiday large", async () => {
      backend({ total: 2, shelfOk: false });
      const view = await render();
      expect(count(view, "season-grid")).toBe(1);
      expect(shelfOf(view)).toBeUndefined();
      expect(large(view)).toContain("holidays.tu_bishvat.name");
    });

    it("Pesach has no row even when the search finds businesses", async () => {
      clock.today = "2027-04-01";
      backend({ total: 2, category: names(5), text: names(5) });
      const view = await render();
      expect(shelfOf(view)).toBeUndefined();
      expect(large(view)).toContain("holidays.pesach.name");
    });
  });

  it("how the businesses were chosen is said under them, and not under an empty list", async () => {
    backend({ total: 1 });
    const view = await render();
    expect(view.indexOf("season_page.businesses_note")).toBeGreaterThan(view.indexOf('data-testid="card"'));
    backend({ total: 0 });
    expect(await render()).not.toContain("season_page.businesses_note");
  });

  it("a holiday in next year says the year; one this year does not (MEH-4406)", async () => {
    backend({ total: 0 });
    const html = await render();
    const line = (slug) => html.slice(html.indexOf(`/producers/holiday/${slug}"`)).split("</a>")[0];
    // On 04/12/2026 Hanukkah is still ahead this year; Purim is in 2027.
    expect(line("hanukkah")).not.toMatch(/202\d/);
    expect(line("purim")).toContain("2027");
  });

  it("metadata points at the one evergreen URL", async () => {
    const meta = await generateMetadata(params);
    expect(JSON.stringify(meta)).toContain("/producers/season");
  });
});

describe("middleware status", () => {
  let middleware;
  beforeEach(async () => {
    vi.resetModules();
    vi.doMock("next-intl/middleware", () => ({ default: () => () => ({ headers: new Map(), __intl: true }) }));
    vi.doMock("next/server", () => ({
      NextResponse: { rewrite: (url, init) => ({ __rewrite: true, url, status: init?.status }), next: () => ({ __next: true }) },
      connection: async () => {},
    }));
    vi.doMock("@sentry/nextjs", () => ({ captureMessage: vi.fn() }));
    middleware = (await import("@/middleware")).default;
    // An answer of "no such category" with a count of 0: the category branch
    // would 404 the hub on it.
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => [], headers: { get: () => "0" } })));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const req = (pathname) => {
    const nextUrl = { pathname, clone() { return { ...nextUrl, clone: nextUrl.clone }; } };
    return { nextUrl, url: `https://staging.mehamakor.online${pathname}`, headers: new Map() };
  };
  const was404 = (res) => Boolean(res?.__rewrite) && res.status === 404;

  it("/producers/season passes through without a backend request", async () => {
    expect(was404(await middleware(req("/he/producers/season")))).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("control: an unknown category under /producers is still a 404", async () => {
    expect(was404(await middleware(req("/he/producers/no-such-category")))).toBe(true);
  });
});
