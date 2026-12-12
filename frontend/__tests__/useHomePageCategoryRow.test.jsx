import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useHomePage } from "@/lib/use-home-page";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import { DELIVERY_DAYS } from "@/lib/delivery-days";

// MEH-3080 — a category filter of the home grid. From 07/12 a sticky
// department chip row set it in place; since 11/12 (improvement 2) the ten
// tiles are home's one category list and link away, so the filter comes only
// from the URL (`?category=`, repeated keys for an old department link) and is
// removed by its applied-filter tag (handleRemoveCategory, one id) or the
// empty state's clear (handleClearCategory). Every other axis the reader set
// must survive either, and the URL must follow.

const router = { replace: vi.fn(), push: vi.fn() };
const localeRouter = { replace: vi.fn(), push: vi.fn() };

const LAT = 32.0853;
const LNG = 34.7818;

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, prefetch, ...p }) => <a href={typeof href === "string" ? href : href?.pathname} {...p}>{children}</a>,  useRouter: () => localeRouter }));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
import { trackEvent } from "@/lib/analytics";
vi.mock("next-intl", () => ({ useTranslations: () => (k) => k }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/use-user-city", () => ({
  useUserCity: () => ({ city: null, setCity: vi.fn() }),
}));
vi.mock("@/lib/recently-viewed", () => ({ getRecentlyViewedIds: () => [] }));
vi.mock("@/lib/friday-mode", () => ({ isFridayMode: () => false }));
vi.mock("@/lib/featured-producer", () => ({ selectFeaturedProducer: () => null }));
vi.mock("@/lib/toast", () => ({
  showToast: { info: vi.fn(), error: vi.fn(), success: vi.fn() },
}));
// A cached fix makes handleNearMe synchronous — no geolocation prompt — which
// is the shortest honest route into the geo-active state.
vi.mock("@/lib/user-location", () => ({
  getUserLocation: () => ({ lat: 32.0853, lng: 34.7818 }),
  setUserLocation: vi.fn(),
}));

// Rows the API hands back. Starts EMPTY and is set per test: the cases that
// need the geo fetch to succeed assign `[producerRow(1)]` before activateGeo,
// and the zero-result cases leave it (or reset it) empty on purpose. Stated
// this way because the previous wording claimed "non-empty by default", which
// is the opposite of the line below it — a comment that misdescribes its own
// fixture is how a reader concludes a test covers a case it never set up.
let rows = [];
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: [] })) },
}));

const producerRow = (id) => ({
  id,
  name: `בית עסק ${id}`,
  slug: `biz-${id}`,
  city: "תל אביב",
  category: "גבינות",
  description: "",
  image_url: null,
  is_verified: false,
  rating: null,
  reviews_count: 0,
});

// Only the /producers listing calls matter here; the hook fires other GETs
// (categories, stats) on mount and they would otherwise pollute every index.
const producerCalls = () =>
  api.get.mock.calls.filter(([url]) => url === "/producers");
const lastProducerParams = () => {
  const calls = producerCalls();
  return calls.length ? calls.at(-1)[1]?.params ?? {} : null;
};

beforeEach(() => {
  rows = [];
  api.get.mockReset();
  api.get.mockImplementation((url) =>
    Promise.resolve({ data: url === "/producers" ? rows : [] })
  );
  showToast.info.mockClear();
  router.replace.mockClear();
  localeRouter.push.mockClear();
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

const activateGeo = async (result) => {
  await act(async () => {
    result.current.handleNearMe();
  });
  await waitFor(() => expect(result.current.geoActive).toBe(true));
};

const mountAt = async (search) => {
  window.history.replaceState(null, "", `/${search}`);
  const hook = renderHook(() => useHomePage());
  await waitFor(() => expect(producerCalls().length).toBeGreaterThan(0));
  return hook;
};

describe("MEH-3080 — a category filter of the home grid, from the URL", () => {
  it("an old single ?category= link loads as a list of one", async () => {
    rows = [producerRow(1)];
    const { result } = await mountAt("?category=7");
    await waitFor(() => expect(lastProducerParams()?.category).toEqual(["7"]));
    expect(result.current.filters.category).toEqual(["7"]);
  });

  it("an old department link (repeated keys) loads every id", async () => {
    rows = [producerRow(1)];
    const { result } = await mountAt("?category=4&category=5");
    await waitFor(() => expect(lastProducerParams()?.category).toEqual(["4", "5"]));
    expect(result.current.filters.category).toEqual(["4", "5"]);
  });

  it("a tag ✕ drops its own id only, and the request and the URL follow", async () => {
    rows = [producerRow(1)];
    const { result } = await mountAt("?category=4&category=5");
    await act(async () => {
      result.current.handleRemoveCategory("4");
    });
    await waitFor(() => expect(lastProducerParams()?.category).toEqual(["5"]));
    expect(new URLSearchParams(window.location.search).getAll("category")).toEqual(["5"]);
    expect(result.current.filters.category).toEqual(["5"]);
    // A removal is its own event: home_category_filter counts tile picks only.
    expect(trackEvent).toHaveBeenLastCalledWith("home_category_removed", { category: "4", remaining: ["5"] });
    expect(trackEvent).not.toHaveBeenCalledWith("home_category_filter", expect.anything());
  });

  it("a city and its day survive a tag ✕", async () => {
    rows = [producerRow(1)];
    const { result } = await mountAt("?category=3&category=4");
    await act(async () => {
      result.current.handleCitySelected("חיפה");
    });
    await act(async () => {
      result.current.handleDaySelected(DELIVERY_DAYS[2]);
    });
    await act(async () => {
      result.current.handleRemoveCategory("4");
    });
    await waitFor(() => expect(lastProducerParams()?.category).toEqual(["3"]));
    const params = lastProducerParams();
    expect(params.delivery_city).toBe("חיפה");
    expect(params.delivery_days).toEqual([DELIVERY_DAYS[2]]);
  });

  it("a city choice keeps the category (it used to be dropped from the fetch)", async () => {
    rows = [producerRow(1)];
    const { result } = await mountAt("?category=3");
    await act(async () => {
      result.current.handleCitySelected("חיפה");
    });
    await waitFor(() => expect(lastProducerParams()?.delivery_city).toBe("חיפה"));
    expect(lastProducerParams().category).toEqual(["3"]);
  });

  it("near-me survives a tag ✕, with no radius widening or toast", async () => {
    rows = [producerRow(1)];
    const { result } = await mountAt("?category=3&category=4");
    await activateGeo(result);
    rows = [];
    const before = producerCalls().length;
    await act(async () => {
      result.current.handleRemoveCategory("4");
    });
    await waitFor(() => expect(lastProducerParams()?.category).toEqual(["3"]));
    const params = lastProducerParams();
    expect(params.lat).toBe(LAT);
    expect(params.lng).toBe(LNG);
    // one geo request at the base radius, not a second at the widened one
    await new Promise((r) => setTimeout(r, 20));
    expect(producerCalls().length - before).toBe(1);
    expect(showToast.info).not.toHaveBeenCalled();
    expect(result.current.geoActive).toBe(true);
  });

  it("clearing keeps the city (it used to reload with the chips alone)", async () => {
    rows = [producerRow(1)];
    const { result } = await mountAt("?category=3");
    await act(async () => {
      result.current.handleCitySelected("חיפה");
    });
    await act(async () => {
      result.current.handleClearCategory();
    });
    await waitFor(() => expect(lastProducerParams()?.category).toBeUndefined());
    expect(lastProducerParams().delivery_city).toBe("חיפה");
    expect(new URLSearchParams(window.location.search).getAll("category")).toEqual([]);
  });

  it("an attribute chip keeps a list of several ids", async () => {
    rows = [producerRow(1)];
    const { result } = await mountAt("?category=4&category=5");
    await act(async () => {
      result.current.handleToggleChip("vegan");
    });
    await waitFor(() => expect(lastProducerParams()?.vegan).toBe(true));
    expect(lastProducerParams().category).toEqual(["4", "5"]);
  });
});

// MEH-3080 (improvement 7): the tiles take their links from the server's list
// of live category pages; without it they keep the query form.
describe("MEH-3080 — the tiles' links", () => {
  const CATS = [
    { id: 5, name: "לחמים ואפייה", slug: "bread" },
    { id: 7, name: "ירקות", slug: "veg" },
  ];
  it("a slug in initialCategoryPages → /producers/<slug>; the rest → ?category=<id>", () => {
    const { result } = renderHook(() =>
      useHomePage({ initialCategories: CATS, initialProducers: [], initialCategoryPages: ["bread"] }),
    );
    const href = (slug) => result.current.categoryCards.find((c) => c.slug === slug).href;
    expect(href("bread")).toBe("/producers/bread");
    expect(href("veg")).toBe("/producers?category=7");
    expect(href("meat")).toBeNull();
  });
  it("no initialCategoryPages → every resolved tile keeps the query form", () => {
    const { result } = renderHook(() => useHomePage({ initialCategories: CATS, initialProducers: [] }));
    expect(result.current.categoryCards.find((c) => c.slug === "bread").href).toBe("/producers?category=5");
  });
});
