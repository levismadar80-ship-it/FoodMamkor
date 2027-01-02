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
// A spy: connection() before notFound() would turn the 404 into a 200.
const connection = vi.fn(async () => {});
vi.mock("next/server", () => ({ connection: () => connection() }));
// The request's Israel day, fixed so the date line is checkable.
vi.mock("@/lib/israel-date", async (importOriginal) => ({
  ...(await importOriginal()),
  israelToday: () => "2026-12-04",
}));
vi.mock("next/cache", () => ({ cacheLife: () => {} }));
vi.mock("@/components/BusinessListBar", () => ({ default: ({ children }) => children }));
vi.mock("@/components/landing/LandingSort", () => ({ default: () => null }));
vi.mock("@/lib/rating-sort-source", () => ({ fetchRatingSortEnabled: async () => false }));
vi.mock("@/components/landing/LandingCityButton", () => ({ default: () => null }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, className }) => <a href={href} className={className}>{children}</a>,
}));
vi.mock("@/components/ProducerCard", () => ({
  default: ({ producer, orderByLine }) => (
    <div data-testid="card">{producer.name}{orderByLine && <i data-testid="order-by">{orderByLine.text}</i>}</div>
  ),
}));
vi.mock("@/components/Breadcrumb", () => ({ default: () => null }));
// Reads its text from the page's i18n provider, which this test does not mount.
vi.mock("@/components/BusinessListHeading", () => ({ default: () => null }));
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
  nextHolidayDay,
} from "@/lib/holiday-pages";
import { formatDate } from "@/lib/format-date";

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

  // Dates typed from the published calendar, not from the code under test.
  it.each([
    ["purim", "2026-12-04", "2027-03-23"], // ahead
    ["purim", "2027-03-23", "2027-03-23"], // on the day
    ["purim", "2027-04-01", "2028-03-12"], // over: 5788
    // Rosh Hashana 5787 ended 13/09/2026; 5788 is 02/10/2027 (the festival
    // day, not the eve of 01/10).
    ["rosh_hashana", "2026-12-04", "2027-10-02"],
    ["rosh_hashana", "2027-10-01", "2027-10-02"], // on the eve
    ["shavuot", "2027-06-11", "2027-06-11"], // the day itself stays this year's
    ["shavuot", "2027-06-12", "2028-05-31"], // the day after: next table
    ["sukkot", "2026-12-04", "2027-10-16"],
  ])("%s on %s → %s", (key, today, day) => {
    expect(nextHolidayDay(key, today)).toBe(day);
  });
});

describe("count gate — generateMetadata + page", () => {
  it("at the threshold: indexable, the cards and the link to the category", async () => {
    backend(HOLIDAY_PAGE_MIN);
    const m = await generateMetadata(params("purim"));
    expect(m.robots).toBeUndefined();
    expect(m.alternates.canonical).toContain("/producers/holiday/purim");
    const html = await render("purim");
    expect(html).toContain('data-testid="holiday-page"');
    expect(html).toContain('href="/producers?category=7"');
    expect(html).not.toContain('data-testid="holiday-empty"');
  });

  // MEH-4605: «to all of them» names the category page when it exists
  // (REGION_PAGE_MIN, the route's gate) and shows them all (one page of 24);
  // under the gate it would be a 404, over 24 it would hide the rest.
  it.each([
    [4, "/producers?category=7"], // under REGION_PAGE_MIN: the category page 404s
    [5, "/producers/chocolate"], // at the gate: the category page
    [24, "/producers/chocolate"], // still one page
    [25, "/producers?category=7"], // the category page would show 24 of 25
  ])("%i businesses → the link goes to %s", async (total, href) => {
    backend(total);
    const html = await render("purim");
    expect(html).toContain(`href="${href}"`);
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
    // /categories plus the events and group-buys reads of «לקראת החג»; never the listing.
    const urls = serverFetch.mock.calls.map(([url]) => url);
    expect(urls.some((u) => u.includes("/producers?"))).toBe(false);
    expect(urls.filter((u) => u.endsWith("/categories"))).toHaveLength(1);
  });

  // MEH-4870: an entry → its card's line; a business with no entry → no line.
  it("«הזמנה עד»: only the cards the backend answered for carry the line", async () => {
    backend(HOLIDAY_PAGE_MIN);
    const listing = serverFetch.getMockImplementation();
    serverFetch.mockImplementation(async (url) =>
      url.includes("/producers/holiday-order-by")
        ? { ok: true, status: 200, json: async () => ({ p1: { open_until: "2027-03-21T10:00:00Z" }, p2: { open_until: null } }) }
        : listing(url),
    );
    const view = await render("purim");
    expect(cards(view)).toBe(HOLIDAY_PAGE_MIN);
    expect(view.match(/data-testid="order-by"/g)).toHaveLength(2);
    expect(view).toContain("holiday_pages.order_by_time");
    expect(view).toContain("holiday_pages.order_closed");
    expect(serverFetch.mock.calls.some(([u]) => u.includes("holiday=2027-03-23&id=p1&id=p2"))).toBe(true);
  });

  it("«לקראת החג»: an event dated in the holiday's window shows as an offer card; none → no section", async () => {
    const { slug, key } = holidayPages()[0];
    const day = nextHolidayDay(key, "2026-12-04");
    backend(HOLIDAY_PAGE_MIN);
    const listing = serverFetch.getMockImplementation();
    serverFetch.mockImplementation(async (url) =>
      url.includes("/events?")
        ? { ok: true, status: 200, json: async () => [{ id: "e1", title: "סדנת סופגניות", event_date: day, producer_name: "מאפייה" }] }
        : url.includes("/group-buys?")
          ? { ok: true, status: 200, json: async () => [] }
          : listing(url),
    );
    const html = await render(slug);
    expect(html).toContain('data-testid="holiday-offers"');
    expect(html).toContain("סדנת סופגניות");
    expect(html).toContain('href="/events/e1"');

    backend(HOLIDAY_PAGE_MIN); // events/group-buys answer the producers mock: no event dates
    expect(await render(slug)).not.toContain('data-testid="holiday-offers"');
  });

  it("«לקראת החג»: a failed events or group-buys read hides the section, never the page", async () => {
    const { slug } = holidayPages()[0];
    backend(HOLIDAY_PAGE_MIN);
    const listing = serverFetch.getMockImplementation();
    serverFetch.mockImplementation(async (url) => {
      if (url.includes("/events?")) throw new Error("network");
      if (url.includes("/group-buys?")) return { ok: false, status: 503, statusText: "Service Unavailable" };
      return listing(url);
    });
    const html = await render(slug);
    expect(html).not.toContain('data-testid="holiday-offers"');
    expect(html).toContain('data-testid="holiday-page"');
  });

  // The food has to be home by the eve (Sapir 31/12); no year when it is near.
  it("the date line names the eve, and a holiday with no eve its own day", async () => {
    backend(HOLIDAY_PAGE_MIN);
    expect(await render("shavuot")).toMatch(
      new RegExp(`holiday-date-line">holiday_pages\\.eve_line[^<]*${formatDate("2027-06-10", "he", "long")}`),
    );
    expect(await render("purim")).toContain(`holiday-date-line">${formatDate("2027-03-23", "he", "long")}<`);
  });

  it("unknown slug: 404 without a request, and the page reads no clock before it", async () => {
    connection.mockClear();
    await expect(generateMetadata(params("pesach"))).rejects.toBeInstanceOf(NotFoundError);
    await expect(generateMetadata(params("xmas"))).rejects.toBeInstanceOf(NotFoundError);
    await expect(HolidayLandingPage(params("xmas"))).rejects.toBeInstanceOf(NotFoundError);
    expect(serverFetch).not.toHaveBeenCalled();
    expect(connection).not.toHaveBeenCalled();
  });

  it("MEH-1754: a failed /categories throws, never an empty state", async () => {
    serverFetch.mockResolvedValue({ ok: false, status: 503, statusText: "Service Unavailable" });
    const err = await generateMetadata(params("purim")).catch((e) => e);
    expect(err).not.toBeInstanceOf(NotFoundError);
    expect(err.status).toBe(503);
  });

  it("an empty page emits no ItemList", async () => {
    backend(0);
    expect(await render("purim")).not.toContain("application/ld+json");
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
      const inCategory = (n, id) => Array.from({ length: n }, (_x, i) => ({ id: `${id}-${i}`, categories: [{ id }] }));
      const catalog = url.includes("/producers?sort=newest") ? [...inCategory(HOLIDAY_PAGE_MIN, 7), ...inCategory(HOLIDAY_PAGE_MIN - 1, 9)] : [];
      return { ok: true, status: 200, headers: { get: () => "0" }, json: async () => catalog };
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
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, headers: { get: () => "0" } })));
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

  it("a known holiday passes through without a backend request (not the region-cell check)", async () => {
    expect(was404(await middleware(req("/he/producers/holiday/purim")))).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("an unknown holiday slug is a real 404", async () => {
    expect(was404(await middleware(req("/he/producers/holiday/xmas")))).toBe(true);
  });
});
