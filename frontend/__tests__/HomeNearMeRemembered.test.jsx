import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useHomePage } from "@/lib/use-home-page";
import api from "@/lib/api";

// Sapir 13/12 — «קרוב אליי» is remembered between visits. A visitor who left
// the page filtered near her comes back to the near list, from the fix she
// already gave (no prompt); clearing the chip or picking a city forgets it.
// Mocks copied from HomeRegionFallbackOneCommit.test.jsx.

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
// MEH-1774: use-home-page now imports the locale-aware router for the chip
// deep-link. Stub it so next-intl's ESM createNavigation never loads under vitest.
const localeRouterPush = vi.fn();
// eslint-disable-next-line design-system/no-html-anchor -- test stand-in for next-intl's Link
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, prefetch, ...p }) => <a href={typeof href === "string" ? href : href?.pathname} {...p}>{children}</a>, 
  useRouter: () => ({ push: localeRouterPush, replace: vi.fn() }),
}));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
// Phosphor glyphs, enumerated by hand,
// not a Proxy — a Proxy's getter runs during import and dereferences the JSX
// runtime before vitest has initialised it (same reason as the equivalent mock
// in ProducersClientDayAxis.test.jsx).
vi.mock("@phosphor-icons/react", () => ({
  ArrowsDownUp: () => null, // MEH-4821: «מיון» (ui/SortSelect.jsx)
  // MEH-2827 PR 4: the «המליצו על בית עסק» links in the empty states.
  ArrowLeft: (p) => <span {...p} />,
  CalendarBlank: (p) => <span {...p} />,
  CaretDown: (p) => <span {...p} />,
  CaretUp: (p) => <span {...p} />,
  MapPin: (p) => <span {...p} />,
  X: (p) => <span {...p} />,
}));
vi.mock("next-intl", () => ({
  useTranslations: () => (k, v) => (v ? `${k}:${JSON.stringify(v)}` : k),
}));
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
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: [] })) },
}));


import { NEAR_ME_KEY, NEAR_ME_MAX_AGE_MS } from "@/lib/home-near-me";
import { STORAGE_KEY } from "@/lib/user-location";

const FIX = { lat: 32.79, lng: 35.01 };
const geoCalls = () => api.get.mock.calls.filter(([p, o]) => p === "/producers" && o?.params?.lat !== undefined);

beforeEach(() => {
  api.get.mockReset();
  api.get.mockImplementation(() => Promise.resolve({ data: [] }));
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/");
  navigator.geolocation = { getCurrentPosition: vi.fn() };
});

describe("useHomePage remembers «קרוב אליי» (Sapir 13/12)", () => {
  it("a return visit with the flag and a stored fix opens near her, with no prompt", async () => {
    localStorage.setItem(NEAR_ME_KEY, String(Date.now()));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(FIX));
    const { result } = renderHook(() => useHomePage());
    await waitFor(() => expect(result.current.geoActive).toBe(true));
    expect(geoCalls()[0][1].params).toMatchObject({ lat: FIX.lat, lng: FIX.lng });
    expect(navigator.geolocation.getCurrentPosition).not.toHaveBeenCalled();
  });

  it("nothing near her: still loading until the list of everyone lands (MEH-3887)", async () => {
    localStorage.setItem(NEAR_ME_KEY, String(Date.now()));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(FIX));
    let land;
    const everyone = new Promise((resolve) => { land = resolve; });
    api.get.mockImplementation((path, options) =>
      path === "/producers" && options?.params?.sort === "distance" && !options.params.radius_km ? everyone : Promise.resolve({ data: [] }));
    const { result } = renderHook(() => useHomePage({ initialProducers: [] }));
    await waitFor(() => expect(result.current.geoEmptyNotice).toBe(true));
    await act(() => Promise.resolve()); // the near read's own ending has run
    expect(result.current.producersLoading).toBe(true);
    await act(async () => land({ data: [] }));
    expect(result.current.producersLoading).toBe(false);
  });

  it("the flag without a stored fix: the default list, nothing asked", async () => {
    localStorage.setItem(NEAR_ME_KEY, String(Date.now()));
    const { result } = renderHook(() => useHomePage());
    await waitFor(() => expect(result.current.producersLoading).toBe(false));
    expect(result.current.geoActive).toBe(false);
    expect(geoCalls()).toHaveLength(0);
    expect(navigator.geolocation.getCurrentPosition).not.toHaveBeenCalled();
  });

  it("a stored fix without the flag (from /map): the default list", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(FIX));
    const { result } = renderHook(() => useHomePage());
    await waitFor(() => expect(result.current.producersLoading).toBe(false));
    expect(result.current.geoActive).toBe(false);
    expect(geoCalls()).toHaveLength(0);
  });

  it("pressing «קרוב אליי» sets the flag; clearing the chip forgets it", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(FIX));
    const { result } = renderHook(() => useHomePage());
    await waitFor(() => expect(result.current.producersLoading).toBe(false));
    act(() => { result.current.handleNearMe(); });
    expect(Number(localStorage.getItem(NEAR_ME_KEY))).toBeGreaterThan(0); // eslint-disable-line no-restricted-syntax -- the test reads back the mark it asserts on
    act(() => result.current.handleClearLocation());
    expect(localStorage.getItem(NEAR_ME_KEY)).toBeNull(); // eslint-disable-line no-restricted-syntax -- the test reads back the mark it asserts on
  });

  it("a mark older than a week is ignored and dropped: the default list", async () => {
    localStorage.setItem(NEAR_ME_KEY, String(Date.now() - NEAR_ME_MAX_AGE_MS - 60_000));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(FIX));
    const { result } = renderHook(() => useHomePage());
    await waitFor(() => expect(result.current.producersLoading).toBe(false));
    expect(result.current.geoActive).toBe(false);
    expect(geoCalls()).toHaveLength(0);
    expect(localStorage.getItem(NEAR_ME_KEY)).toBeNull(); // eslint-disable-line no-restricted-syntax -- the test reads back the mark it asserts on
  });

  it("picking a city forgets it", async () => {
    localStorage.setItem(NEAR_ME_KEY, String(Date.now()));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(FIX));
    const { result } = renderHook(() => useHomePage());
    await waitFor(() => expect(result.current.geoActive).toBe(true));
    act(() => result.current.handleCitySelected("חיפה"));
    expect(localStorage.getItem(NEAR_ME_KEY)).toBeNull(); // eslint-disable-line no-restricted-syntax -- the test reads back the mark it asserts on
  });
});
