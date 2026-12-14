/**
 * MEH-4406 — the season hub (/producers/season).
 *
 * Held here:
 *   1. The businesses in season are the backend's answer to ?in_season=true,
 *      drawn as cards; zero → the empty line with a link to all businesses.
 *   2. MEH-1754: a backend fault on the listing THROWS (never "none in season").
 *   3. The recipes block is optional: a failed read hides it, not the page.
 *   4. Every holiday page is listed, nearest first, by its next date.
 *   5. The middleware never sends /producers/season to the category check.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/env", () => ({ SITE_URL: "https://mehamakor.co.il", API_URL: "https://api.example.test" }));
const serverFetch = vi.fn();
vi.mock("@/lib/server-fetch", () => ({ serverFetch: (...args) => serverFetch(...args) }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/israel-date", async (importOriginal) => ({
  ...(await importOriginal()),
  israelToday: () => "2026-12-04",
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }) => <a href={href}>{children}</a>,
}));
vi.mock("@/components/ProducerCard", () => ({
  default: ({ producer }) => <div data-testid="card">{producer.name}</div>,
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
import { holidayPages, holidaysByNextDate } from "@/lib/holiday-pages";

const producer = (i) => ({ id: `p${i}`, name: `עסק ${i}`, slug: `biz-${i}` });

function backend({ total = 0, listingOk = true, recipes = [], recipesOk = true } = {}) {
  serverFetch.mockImplementation(async (url) => {
    if (url.includes("/recipes/in-season")) {
      if (!recipesOk) throw new Error("down");
      return { ok: true, status: 200, json: async () => recipes };
    }
    expect(url).toContain("/producers?in_season=true");
    return {
      ok: listingOk,
      status: listingOk ? 200 : 503,
      headers: { get: (h) => (h.toLowerCase() === "x-total-count" ? String(total) : null) },
      json: async () => Array.from({ length: Math.min(total, 24) }, (_, i) => producer(i + 1)),
    };
  });
}

const params = { params: Promise.resolve({ locale: "he" }) };
const render = async () => renderToStaticMarkup(await SeasonHubPage(params));
const count = (html, id) => (html.match(new RegExp(`data-testid="${id}"`, "g")) || []).length;

beforeEach(() => {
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

  it("lists every holiday page, nearest first, and links the owners' guide", async () => {
    backend({ total: 0 });
    const html = await render();
    const order = holidaysByNextDate("2026-12-04").map((h) => h.slug);
    expect(order).toHaveLength(holidayPages().length);
    expect(order[0]).toBe("hanukkah");
    const positions = order.map((slug) => html.indexOf(`/producers/holiday/${slug}"`));
    expect(positions.every((p) => p > 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(html).toContain('href="/about/for-businesses/guides/seasonal-calendar"');
  });

  it("a holiday in next year says the year; one this year does not (MEH-4406)", async () => {
    backend({ total: 0 });
    const html = await render();
    const line = (slug) => html.slice(html.indexOf(`/producers/holiday/${slug}"`)).split("</li>")[0];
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
