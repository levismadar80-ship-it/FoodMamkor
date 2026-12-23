import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useHomePage } from "@/lib/use-home-page";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import { israelToday } from "@/lib/israel-date";

// MEH-3080 (Sapir 07/12) — home's sticky category row filters the grid in
// place. A tap hands a LIST of ids (a chip is a department of several
// categories); every other axis the reader set must survive it, the URL must
// carry it as repeated keys, and an old single ?category= link still loads.

const router = { replace: vi.fn(), push: vi.fn() };
const localeRouter = { replace: vi.fn(), push: vi.fn() };

const LAT = 32.0853;
const LNG = 34.7818;

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, prefetch, ...p }) => <a href={typeof href === "string" ? href : href?.pathname} {...p}>{children}</a>,  useRouter: () => localeRouter }));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("next-intl", () => ({ useTranslations: () => (k) => k }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/use-user-city", () => ({
  readUserCity: () => null,
  useUserCity: () => ({ setCity: vi.fn() }),
  useUserCityInRender: () => null,
}));
vi.mock("@/lib/recently-viewed", async (importOriginal) => ({
  ...(await importOriginal()), getRecentlyViewedIds: () => [] }));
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

describe("MEH-3080 — the category row filters home in place", () => {
  it("0 → many: the request and the URL carry every id of the group", async () => {
    rows = [producerRow(1)];
    const { result } = renderHook(() => useHomePage());
    await waitFor(() => expect(producerCalls().length).toBeGreaterThan(0));
    await act(async () => {
      result.current.handleCategorySelect(["4", "5"]);
    });
    await waitFor(() => expect(lastProducerParams()?.category).toEqual(["4", "5"]));
    expect(new URLSearchParams(window.location.search).getAll("category")).toEqual(["4", "5"]);
    expect(result.current.filters.category).toEqual(["4", "5"]);
  });

  it("a city and a date survive a category tap", async () => {
    // eslint-disable-next-line no-restricted-syntax -- the test's own date, on the clock the hook reads; nothing is hydrated here
    const date = israelToday();
    rows = [producerRow(1)];
    const { result } = renderHook(() => useHomePage());
    await waitFor(() => expect(producerCalls().length).toBeGreaterThan(0));
    await act(async () => {
      result.current.handleCitySelected("חיפה");
    });
    await act(async () => {
      result.current.handleWhen(date);
    });
    await act(async () => {
      result.current.handleCategorySelect(["3"]);
    });
    await waitFor(() => expect(lastProducerParams()?.category).toEqual(["3"]));
    const params = lastProducerParams();
    expect(params.delivery_city).toBe("חיפה");
    expect(params.available_on).toBe(date);
  });

  it("a city choice keeps the category (it used to be dropped from the fetch)", async () => {
    rows = [producerRow(1)];
    const { result } = renderHook(() => useHomePage());
    await waitFor(() => expect(producerCalls().length).toBeGreaterThan(0));
    await act(async () => {
      result.current.handleCategorySelect(["3"]);
    });
    await act(async () => {
      result.current.handleCitySelected("חיפה");
    });
    await waitFor(() => expect(lastProducerParams()?.delivery_city).toBe("חיפה"));
    expect(lastProducerParams().category).toEqual(["3"]);
  });

  it("near-me survives a category tap, with no radius widening or toast", async () => {
    rows = [producerRow(1)];
    const { result } = renderHook(() => useHomePage());
    await activateGeo(result);
    rows = [];
    const before = producerCalls().length;
    await act(async () => {
      result.current.handleCategorySelect(["3"]);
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
    const { result } = renderHook(() => useHomePage());
    await waitFor(() => expect(producerCalls().length).toBeGreaterThan(0));
    await act(async () => {
      result.current.handleCitySelected("חיפה");
    });
    await act(async () => {
      result.current.handleCategorySelect(["3"]);
    });
    await act(async () => {
      result.current.handleClearCategory();
    });
    await waitFor(() => expect(lastProducerParams()?.category).toBeUndefined());
    expect(lastProducerParams().delivery_city).toBe("חיפה");
    expect(new URLSearchParams(window.location.search).getAll("category")).toEqual([]);
  });

  it("an attribute chip keeps a group of several ids", async () => {
    rows = [producerRow(1)];
    const { result } = renderHook(() => useHomePage());
    await waitFor(() => expect(producerCalls().length).toBeGreaterThan(0));
    await act(async () => {
      result.current.handleCategorySelect(["4", "5"]);
    });
    await act(async () => {
      result.current.handleToggleChip("vegan");
    });
    await waitFor(() => expect(lastProducerParams()?.vegan).toBe(true));
    expect(lastProducerParams().category).toEqual(["4", "5"]);
  });

  it("an old single ?category= link loads as a list of one", async () => {
    window.history.replaceState(null, "", "/?category=7");
    rows = [producerRow(1)];
    const { result } = renderHook(() => useHomePage());
    await waitFor(() => expect(lastProducerParams()?.category).toEqual(["7"]));
    expect(result.current.filters.category).toEqual(["7"]);
  });
});
