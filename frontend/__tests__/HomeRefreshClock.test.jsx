/**
 * MEH-4825: how often the home page is rebuilt.
 *
 * Vercel bills each rebuild, and a page's clock is the SHORTEST lifetime among
 * its server reads. One read left at 60 s rebuilds the whole page every minute,
 * so the test looks at every read and every cacheLife of a real render, with
 * only the network and next/cache replaced.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProducerDetailSchema } from "@/lib/schemas";
import { contractRow, uuidFor } from "./helpers/contract-row";
import { PRODUCERS_TAG } from "@/lib/producer-cache";

const serverFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server-fetch", () => ({ serverFetch }));
const cacheLife = vi.hoisted(() => vi.fn());
const cacheTag = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ cacheLife, cacheTag }));
const holiday = vi.hoisted(() => ({ current: null }));
vi.mock("@/lib/holidays", async (importOriginal) => ({ ...(await importOriginal()), getActiveHoliday: () => holiday.current }));
vi.mock("@/lib/featured-producer", () => ({ selectFeaturedProducer: (rows) => rows[0] ?? null }));
vi.mock("@/app/[locale]/home/HomeClient", () => ({ default: () => null }));
vi.mock("@/components/i18n/RouteMessagesProvider", () => ({ default: ({ children }) => children }));
vi.mock("@/lib/client-messages", () => ({ routeMessages: () => [] }));
vi.mock("@/lib/home-hero-image", () => ({ preloadHeroImage: () => {} }));
vi.mock("@/lib/top-categories", () => ({ siteTopCategoryList: async () => null }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k) => k }));

import HomePage from "@/app/[locale]/page.js";

const TEN_MINUTES = 600;
const business = contractRow(ProducerDetailSchema, { id: uuidFor("b1"), name: "מאפיית הבוקר", slug: "b1" });

/** Answers every path; a path containing `failing` answers 503. */
function answer(failing) {
  serverFetch.mockImplementation(async (url) => {
    const path = String(url);
    if (failing && path.includes(failing)) return new Response("", { status: 503 });
    let body = [];
    if (path.includes("/stats")) body = {};
    else if (path.includes(`/producers/${business.id}`)) body = business;
    else if (path.includes("/producers")) body = [business];
    return new Response(JSON.stringify(body), { status: 200, headers: { "x-total-count": "1" } });
  });
}
const renderHome = () => HomePage({ params: Promise.resolve({ locale: "he" }) });
const clocks = () => cacheLife.mock.calls.map(([life]) => life.revalidate);

beforeEach(() => {
  serverFetch.mockReset();
  cacheLife.mockReset();
  cacheTag.mockReset();
  holiday.current = { key: "chanuka", upcoming: true, searchParams: { q: "שמן זית" }, categorySlug: "oil" };
});

describe("home page refresh clock", () => {
  it("every read is kept ten minutes or more, and refreshed when a business saves", async () => {
    answer();
    await renderHome();
    const reads = serverFetch.mock.calls.map(([url, init]) => ({ url: String(url), next: init?.next }));
    const paths = reads.map((read) => read.url).join(" ");
    // Control: the helpers' reads are in the list too, not only the page's own.
    for (const path of ["/stats", "/events/upcoming", "/group-buys", "/recipes/in-season", `/producers/${business.id}`]) {
      expect(paths).toContain(path);
    }
    expect(reads.filter(({ next }) => !(next?.revalidate >= TEN_MINUTES))).toEqual([]);
    expect(reads.filter(({ next }) => !next?.tags?.includes(PRODUCERS_TAG))).toEqual([]);
    expect(cacheTag).toHaveBeenCalledWith(PRODUCERS_TAG);
    expect(clocks().length).toBeGreaterThan(0);
    expect(Math.min(...clocks())).toBeGreaterThanOrEqual(TEN_MINUTES);
  });

  // A page built while the backend was down is replaced after a minute, not ten.
  it.each(["/stats", "/categories", "/events/upcoming", "/recipes/in-season", "in_season=true", `/producers/${business.id}`])(
    "a failed %s read shortens the clock to a minute",
    async (failing) => {
      answer(failing);
      await renderHome();
      expect(Math.min(...clocks())).toBe(60);
    },
  );

  it("a failed holiday shelf read shortens the clock too", async () => {
    answer("?q=");
    await renderHome();
    expect(Math.min(...clocks())).toBe(60);
  });
});
