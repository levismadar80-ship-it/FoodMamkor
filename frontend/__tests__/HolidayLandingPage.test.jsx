/**
 * MEH-4285 — holiday pages (/producers/holiday/<slug>).
 *
 * What is held here, and how each would fail silently:
 *   1. The count gate. 0 businesses → an empty state (200, noindex), 1–2 → the
 *      cards (200, noindex), HOLIDAY_PAGE_MIN and up → indexable. A known
 *      holiday is never a 404, so its URL keeps its links between seasons.
 *   2. MEH-1754: a backend fault THROWS. An empty state shown for a 503 would
 *      be a noindex page by mistake, and would look like a passing test.
 *   3. The 404 status: middleware mints it for an unknown slug from config,
 *      and never sends /producers/holiday/<slug> to the region-cell check
 *      ("holiday" is not a category — that check would 404 every page).
 *   4. The sitemap lists only pages at or above the gate.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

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
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ cacheLife: () => {} }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, className }) => <a href={href} className={className}>{children}</a>,
}));
vi.mock("@/components/ProducerCard", () => ({
  default: ({ producer }) => <div data-testid="card">{producer.name}</div>,
}));
vi.mock("@/components/Breadcrumb", () => ({ default: () => null }));
vi.mock("@/components/ui/BackLink", () => ({ default: ({ label }) => <span>{label}</span> }));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async ({ namespace }) => {
    const t = (key, params) => `${namespace}.${key}${params ? JSON.stringify(params) : ""}`;
    t.has = () => true;
    return t;
  },
}));

import HolidayLandingPage, { generateMetadata } from "@/app/[locale]/producers/holiday/[holidaySlug]/page";
import {
  HOLIDAY_PAGE_MIN,
  getHolidayPage,
  holidayPageHref,
  holidayPages,
  nextHolidayStart,
} from "@/lib/holiday-pages";

const CATEGORIES = [
  { id: 7, slug: "chocolate" },
  { id: 9, slug: "fruit" },
];
const producer = (i) => ({ id: `p${i}`, name: `עסק ${i}`, slug: `biz-${i}` });

/** /categories, then /producers?category= carrying `total` in X-Total-Count. */
function backend(total, { categories = CATEGORIES, header = true } = {}) {
  serverFetch.mockImplementation(async (url) => {
    if (url.endsWith("/categories")) return { ok: true, status: 200, json: async () => categories };
    return {
      ok: true,
      status: 200,
      statusText: "OK",
      headers: { get: (h) => (header && h.toLowerCase() === "x-total-count" ? String(total) : null) },
      json: async () => Array.from({ length: Math.min(total, 24) }, (_, i) => producer(i + 1)),
    };
  });
}

const params = (holidaySlug, locale = "he") => ({ params: Promise.resolve({ holidaySlug, locale }) });
const render = async (slug) => renderToStaticMarkup(await HolidayLandingPage(params(slug)));
const cards = (html) => (html.match(/data-testid="card"/g) || []).length;

beforeEach(() => {
  serverFetch.mockReset();
});

describe("config — lib/holiday-pages", () => {
  it("one page per holiday that has a category; Pesach has none", () => {
    expect(holidayPages().map((p) => p.slug)).toEqual([
      "rosh-hashana",
      "sukkot",
      "hanukkah",
      "tu-bishvat",
      "purim",
      "shavuot",
    ]);
    expect(getHolidayPage("pesach")).toBeNull();
  });

  it("the shelf's link target is the page path of the key", () => {
    expect(holidayPageHref("purim")).toBe("/producers/holiday/purim");
    expect(holidayPageHref("nope")).toBeNull();
  });

  it("next date: this year's while it is still ahead or on, next year's once it has ended", () => {
    expect(nextHolidayStart("purim", "2026-12-04")).toBe("2027-03-23");
    expect(nextHolidayStart("purim", "2027-03-23")).toBe("2027-03-23");
    // Purim 5787 is over; the 5788 one (12/03/2028) is next.
    expect(nextHolidayStart("purim", "2027-04-01")).toBe("2028-03-12");
  });
});

describe("count gate — generateMetadata + page", () => {
  it("at the threshold: indexable, the cards and the link to the category", async () => {
    backend(HOLIDAY_PAGE_MIN);
    const m = await generateMetadata(params("purim"));
    expect(m.robots).toBeUndefined();
    expect(m.alternates.canonical).toContain("/producers/holiday/purim");
    const html = await render("purim");
    expect(cards(html)).toBe(HOLIDAY_PAGE_MIN);
    expect(html).toContain('href="/producers?category=7"');
    expect(html).not.toContain('data-testid="holiday-empty"');
  });

  it("one business: the card shows, the page is noindex (thin), not a 404", async () => {
    backend(1);
    const m = await generateMetadata(params("purim"));
    expect(m.robots).toEqual({ index: false, follow: true });
    expect(cards(await render("purim"))).toBe(1);
  });

  it("zero businesses: an empty state that names the holiday, noindex, no link to an empty category", async () => {
    backend(0);
    const m = await generateMetadata(params("tu-bishvat"));
    expect(m.robots).toEqual({ index: false, follow: true });
    const html = await render("tu-bishvat");
    expect(cards(html)).toBe(0);
    expect(html).toContain('data-testid="holiday-empty"');
    expect(html).toContain("holiday_pages.empty");
    expect(html).not.toContain("/producers?category=");
  });

  it("the category is missing from /categories: the empty state, no listing request", async () => {
    backend(5, { categories: [] });
    const html = await render("purim");
    expect(html).toContain('data-testid="holiday-empty"');
    expect(serverFetch).toHaveBeenCalledTimes(1);
  });

  it("the date line carries the next date of the holiday", async () => {
    backend(HOLIDAY_PAGE_MIN);
    expect(await render("purim")).toContain('data-testid="holiday-date-line"');
  });

  it("unknown slug: 404 without a request", async () => {
    await expect(generateMetadata(params("pesach"))).rejects.toBeInstanceOf(NotFoundError);
    await expect(generateMetadata(params("xmas"))).rejects.toBeInstanceOf(NotFoundError);
    expect(serverFetch).not.toHaveBeenCalled();
  });

  it("MEH-1754: a failed listing throws, never an empty state", async () => {
    serverFetch.mockImplementation(async (url) =>
      url.endsWith("/categories")
        ? { ok: true, status: 200, json: async () => CATEGORIES }
        : { ok: false, status: 503, statusText: "Service Unavailable", headers: { get: () => null } },
    );
    const err = await generateMetadata(params("purim")).catch((e) => e);
    expect(err).not.toBeInstanceOf(NotFoundError);
    expect(err.status).toBe(503);
  });

  it("MEH-1754: a missing X-Total-Count throws, never reads as zero", async () => {
    backend(0, { header: false });
    const err = await generateMetadata(params("purim")).catch((e) => e);
    expect(err).not.toBeInstanceOf(NotFoundError);
    expect(err.status).toBe(502);
  });
});

describe("sitemap", () => {
  it("lists a holiday page only at or above the threshold", async () => {
    serverFetch.mockImplementation(async (url) => {
      if (url.endsWith("/categories")) return { ok: true, status: 200, json: async () => CATEGORIES };
      const total = url.includes("category=7") ? HOLIDAY_PAGE_MIN : url.includes("category=9") ? HOLIDAY_PAGE_MIN - 1 : 0;
      return { ok: true, status: 200, headers: { get: (h) => (h.toLowerCase() === "x-total-count" ? String(total) : null) }, json: async () => [] };
    });
    const { default: sitemap } = await import("@/app/sitemap");
    const urls = (await sitemap()).map((e) => e.url).filter((u) => u.includes("/producers/holiday/"));
    expect(urls.some((u) => u.endsWith("/producers/holiday/purim"))).toBe(true);
    // fruit (Sukkot, Tu BiShvat) is one short; the rest have no category here.
    expect(urls.some((u) => u.includes("tu-bishvat") || u.includes("sukkot") || u.includes("shavuot"))).toBe(false);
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
    global.fetch = vi.fn(async () => ({ ok: true, status: 200, headers: { get: () => "0" } }));
  });
  afterEach(() => vi.restoreAllMocks());

  const req = (pathname) => {
    const nextUrl = { pathname, clone() { return { ...nextUrl, clone: nextUrl.clone }; } };
    return { nextUrl, url: `https://staging.mehamakor.online${pathname}`, headers: new Map() };
  };
  const was404 = (res) => Boolean(res?.__rewrite) && res.status === 404;

  it("a known holiday passes through without a backend request (not the region-cell check)", async () => {
    expect(was404(await middleware(req("/he/producers/holiday/purim")))).toBe(false);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("an unknown holiday slug is a real 404", async () => {
    expect(was404(await middleware(req("/he/producers/holiday/xmas")))).toBe(true);
  });
});
