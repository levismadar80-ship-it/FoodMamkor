/**
 * MEH-3080 (improvement 10, research 11/12) — the home page's first HTML
 * carries at most HOME_SSR_PRODUCER_BUDGET businesses, and nothing that counts
 * goes wrong because of it.
 *
 * Before: app/[locale]/page.js passed the whole GET /producers answer to the
 * browser. At 34 businesses that is fine; every new business made the page
 * heavier (and past 100 the API's page cut it anyway). Now the server cuts the
 * rows to the budget and sends, read off the whole answer, the total, the
 * «היכרות» pick and the categories that have businesses.
 *
 * The guard is on the SERVER RENDER itself (the props HomeClient gets), not on
 * the helper alone: a later edit that passes the uncut list back would pass a
 * helper test and fail this one.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, renderHook, screen, act, waitFor } from "@testing-library/react";
import { ProducerDetailSchema } from "@/lib/schemas";
import { contractRow, uuidFor } from "./helpers/contract-row";
import { budgetHomeFeed, HOME_FIRST_PAGE, HOME_SSR_PRODUCER_BUDGET } from "@/lib/home-feed-budget";
import HomePage from "@/app/[locale]/page.js";
import { useHomePage, LOAD_MORE_CAP } from "@/lib/use-home-page";
import { HomeProducersGrid } from "@/app/[locale]/home/HomeProducersGrid";

const serverFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server-fetch", () => ({ serverFetch }));
vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {} }));
const homeClientProps = vi.hoisted(() => ({ current: null }));
vi.mock("@/app/[locale]/home/HomeClient", () => ({
  default: (props) => {
    homeClientProps.current = props;
    return null;
  },
}));
vi.mock("@/components/i18n/RouteMessagesProvider", () => ({ default: ({ children }) => children }));
vi.mock("@/lib/client-messages", () => ({ routeMessages: () => [] }));
vi.mock("@/lib/whats-on-ssr", () => ({ fetchWhatsOnSeed: async () => null }));
vi.mock("@/lib/holiday-shelf-ssr", () => ({ fetchHolidayShelfSeed: async () => null }));
vi.mock("@/lib/home-hero-image", () => ({ preloadHeroImage: () => {} }));
vi.mock("@/lib/top-categories", () => ({ siteTopCategoryList: async () => null }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k) => k }));

const api = vi.hoisted(() => ({ get: vi.fn(() => Promise.resolve({ data: [] })) }));
vi.mock("@/lib/api", () => ({ default: api }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, prefetch, ...p }) => <a href={typeof href === "string" ? href : href?.pathname} {...p}>{children}</a>,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/use-user-city", () => ({
  readUserCity: () => null,
  useUserCity: () => ({ setCity: vi.fn() }),
  useUserCityInRender: () => null,
}));
vi.mock("@/lib/recently-viewed", async (importOriginal) => ({
  ...(await importOriginal()), getRecentlyViewedIds: () => [] }));
vi.mock("@/lib/friday-mode", () => ({ isFridayMode: () => false }));
vi.mock("@/lib/toast", () => ({ showToast: { info: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/user-location", () => ({ getUserLocation: () => null, setUserLocation: vi.fn() }));

const CAT_A = { id: 1, name: "גבינות", slug: "cheese" };
const CAT_B = { id: 2, name: "מאפים", slug: "bakery" };
const row = (i, extra = {}) =>
  contractRow(ProducerDetailSchema, {
    id: uuidFor(`b${i}`),
    name: `עסק ${i}`,
    slug: `b${i}`,
    categories: [i % 2 ? CAT_B : CAT_A],
    ...extra,
  });
const catalog = (n) => Array.from({ length: n }, (_, i) => row(i));

/** A serverFetch that answers every path with an empty list, and /producers with `rows`. */
function answer(rows, total = rows.length) {
  serverFetch.mockImplementation(async (url) => {
    const path = String(url).replace(/^.*?\/(producers|categories|stats|recipes)/, "/$1");
    const body = path === "/producers" ? rows : path === "/stats" ? {} : [];
    const headers = new Headers(path === "/producers" ? { "x-total-count": String(total) } : {});
    return { ok: true, headers, json: async () => body };
  });
}

async function serverRender() {
  homeClientProps.current = null;
  const tree = await HomePage({ params: Promise.resolve({ locale: "he" }) });
  // The shell is a fragment of plain elements; render it to reach HomeClient.
  render(tree);
  return homeClientProps.current;
}

beforeEach(() => {
  serverFetch.mockReset();
  api.get.mockClear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("the budget's numbers", () => {
  it("the server sends every card home can show, and no more (cap = budget)", () => {
    // A smaller budget would make a restored or expanded grid wait on a fetch
    // before its first paint (MEH-3983); a larger one is weight no card uses.
    expect(HOME_SSR_PRODUCER_BUDGET).toBe(LOAD_MORE_CAP);
    expect(LOAD_MORE_CAP).toBe(HOME_FIRST_PAGE * 2);
  });

  it("the first page fills whole rows at 2 columns (phone) and 4 (desktop)", () => {
    expect(HOME_FIRST_PAGE % 2).toBe(0);
    expect(HOME_FIRST_PAGE % 4).toBe(0);
  });
});

describe("server render guard: never more than the budget", () => {
  it.each([
    [0, 0],
    [1, 1],
    [HOME_SSR_PRODUCER_BUDGET, HOME_SSR_PRODUCER_BUDGET],
    [HOME_SSR_PRODUCER_BUDGET + 10, HOME_SSR_PRODUCER_BUDGET],
    [100, HOME_SSR_PRODUCER_BUDGET],
  ])("a catalog of %i sends %i rows, with the true total", async (size, sent) => {
    answer(catalog(size));
    const props = await serverRender();
    expect(props.initialProducers).toHaveLength(sent);
    expect(props.initialProducersTotal).toBe(size);
    // The flag, not a second copy of the rows (the page must not carry them twice).
    expect(props.initialCatalogWhole).toBe(size <= HOME_SSR_PRODUCER_BUDGET);
    expect(JSON.stringify(props).length, "no other prop smuggles the whole list back").toBeLessThan(
      JSON.stringify(props.initialProducers).length + 4000,
    );
  });

  it("the chip gate still counts the WHOLE catalog, past the budget", async () => {
    answer(catalog(HOME_SSR_PRODUCER_BUDGET + 10));
    const props = await serverRender();
    expect(props.initialChipGate?.complete).toBe(true);
  });

  // The API stops at 100 rows: past that the answer is not the whole catalog.
  it("100 rows of 130: 24 sent, the total is 130, and nothing claims the catalog is whole", async () => {
    answer(catalog(100), 130);
    const props = await serverRender();
    expect(props.initialProducers).toHaveLength(HOME_SSR_PRODUCER_BUDGET);
    expect(props.initialProducersTotal).toBe(130);
    expect(props.initialCatalogWhole).toBe(false);
    // A category may sit in the 30 rows the API did not send.
    expect(props.initialCategoryIds).toBeNull();
    expect(props.initialChipGate?.complete).not.toBe(true);
  });

  it("a recommended business past the budget is still the «היכרות» pick", async () => {
    const rows = catalog(HOME_SSR_PRODUCER_BUDGET + 5);
    rows[HOME_SSR_PRODUCER_BUDGET + 2] = row(99, { is_recommended: true, short_description: "גבינות עיזים" });
    answer(rows);
    const props = await serverRender();
    expect(props.initialFeatured?.name).toBe("עסק 99");
  });

  it("a failed feed sends nothing, so the browser fetches as before", async () => {
    serverFetch.mockResolvedValue({ ok: false, headers: new Headers(), json: async () => null });
    const props = await serverRender();
    expect(props.initialProducers).toBeNull();
    expect(props.initialProducersTotal).toBeNull();
  });
});

describe("budgetHomeFeed", () => {
  it("names only the categories that have businesses, over the whole list", () => {
    const rows = catalog(HOME_SSR_PRODUCER_BUDGET + 4);
    rows.push(row(500, { categories: [{ id: 7, name: "דבש", slug: "honey" }] }));
    const feed = budgetHomeFeed(rows, rows.length);
    expect(new Set(feed.categoryIds)).toEqual(new Set(["1", "2", "7"]));
  });

  it("a list that is not the whole catalog names no categories (one may sit past it)", () => {
    const rows = catalog(30);
    expect(budgetHomeFeed(rows, 130).categoryIds).toBeNull();
    expect(budgetHomeFeed(rows, 130).total).toBe(130);
  });
});

describe("the grid against the total, not the rows held", () => {
  it("34 businesses, 24 rows: 12 shown, «show more», and at the cap the link", async () => {
    const rows = catalog(HOME_SSR_PRODUCER_BUDGET);
    const { result } = renderHook(() =>
      useHomePage({ initialProducers: rows, initialCategories: [], initialProducersTotal: 34, initialFeatured: null }),
    );
    expect(result.current.visibleProducers).toHaveLength(HOME_FIRST_PAGE);
    expect(result.current.producersTotal).toBe(34);
    expect(result.current.hasMore).toBe(true);
    act(() => result.current.handleLoadMore());
    expect(result.current.visibleProducers).toHaveLength(LOAD_MORE_CAP);
    // At the cap with 10 more in the feed: hasMore stays true, so the grid
    // shows the link to /producers (it was the button's twin before MEH-3080).
    expect(result.current.hasMore).toBe(true);
    expect(api.get).not.toHaveBeenCalledWith("/producers", expect.anything());
  });

  it("a row the schema drops is not counted: the total is what can arrive", async () => {
    const rows = catalog(HOME_SSR_PRODUCER_BUDGET);
    rows[3] = { id: "not-a-business" };
    api.get.mockImplementation((url) =>
      url === "/producers"
        ? Promise.resolve({ data: rows, headers: { "x-total-count": "40" } })
        : Promise.resolve({ data: [] }),
    );
    const { result } = renderHook(() =>
      useHomePage({ initialProducers: null, initialCategories: [], initialProducersTotal: null, initialFeatured: null }),
    );
    await waitFor(() => expect(result.current.producers).toHaveLength(HOME_SSR_PRODUCER_BUDGET - 1));
    expect(result.current.producersTotal).toBe(39);
    api.get.mockImplementation(() => Promise.resolve({ data: [] }));
  });

  it("the server's «היכרות» pick stands until a browser fetch replaces the list", async () => {
    const featured = { name: "מחלבה", href: "/p/x", quote: "q" };
    const { result } = renderHook(() =>
      useHomePage({ initialProducers: catalog(3), initialCategories: [], initialProducersTotal: 3, initialFeatured: featured }),
    );
    expect(result.current.featuredProducer).toBe(featured);
  });
});

describe("the grid's labels say how many", () => {
  async function renderGrid(over) {
    const rows = catalog(HOME_SSR_PRODUCER_BUDGET);
    const props = {
      producers: rows,
      producersLoading: false,
      visibleProducers: rows.slice(0, HOME_FIRST_PAGE),
      hasMore: true,
      producersTotal: 34,
      visibleCount: HOME_FIRST_PAGE,
      chips: {},
      categories: [],
      filters: { category: [], delivery_city: "", has_delivery: false, delivery_days: [] },
      onLoadMore: () => {},
      onClearCategory: () => {},
      ...over,
    };
    return render(<HomeProducersGrid {...props} />);
  }

  it("the button names the cards it adds; the counter names the total", async () => {
    // From md up the counter answers a filter (15/12, preview direction); on a
    // phone the line above the list always has it (28/12).
    const { unmount } = await renderGrid();
    expect(screen.getByTestId("home-results-toolbar")).toHaveClass("md:hidden");
    expect(screen.getByTestId("home-results-toolbar").textContent).toContain(`"total":34`);
    unmount();
    await renderGrid({ chips: { has_delivery: true } });
    expect(screen.getByTestId("producers-counter").textContent).toContain(`"total":34`);
    expect(screen.getByRole("button", { name: /home\.producers\.load_more/ }).textContent).toContain(
      `"count":${HOME_FIRST_PAGE}`,
    );
  });

  it("the button never promises more than the feed has", async () => {
    await renderGrid({ producersTotal: HOME_FIRST_PAGE + 3 });
    expect(screen.getByRole("button", { name: /home\.producers\.load_more/ }).textContent).toContain(`"count":3`);
  });

  it("at the cap, unfiltered: the link names every business", async () => {
    await renderGrid({ visibleCount: LOAD_MORE_CAP });
    const link = screen.getByRole("link", { name: /all_businesses_count/ });
    expect(link.getAttribute("href")).toBe("/producers");
    expect(link.textContent).toContain(`"count":34`);
  });

  it("at the cap, filtered: no number, since /producers is not the filtered list", async () => {
    await renderGrid({
      visibleCount: LOAD_MORE_CAP,
      cityActive: "חיפה",
      filters: { category: [], delivery_city: "חיפה", has_delivery: false, delivery_days: [] },
    });
    expect(screen.queryByRole("link", { name: /all_businesses_count/ })).toBeNull();
    expect(screen.getByRole("link", { name: "home.producers.all_businesses" })).toBeInTheDocument();
  });
});

vi.mock("next-intl", () => ({
  useTranslations: () => (k, v) => (v ? `${k}:${JSON.stringify(v)}` : k),
}));
vi.mock("framer-motion", () => ({
  useInView: () => true,
  motion: { div: ({ children, initial, whileInView, viewport, transition, ...p }) => <div {...p}>{children}</div> },
}));
vi.mock("@/components/ProducerCard", () => ({ default: ({ producer }) => <div data-testid="card">{producer.name}</div> }));
vi.mock("@/components/ChipScrollRow", () => ({ default: () => null }));
