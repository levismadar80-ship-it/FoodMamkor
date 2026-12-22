/**
 * MEH-4063 — the home trust band's count comes from the server shell, so the
 * first render already has it (no skeleton that turns into a number after the
 * paint). The browser's own /stats read still runs and has the last word.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

vi.mock("@/lib/route-memory", async (importOriginal) => ({
  ...(await importOriginal()),
  consumeHistoryReturn: () => false,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/" }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("next-intl", () => ({ useTranslations: () => (k) => k, useLocale: () => "he" }));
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
vi.mock("@/lib/featured-producer", () => ({ selectFeaturedProducer: () => null }));
vi.mock("@/lib/toast", () => ({ showToast: { info: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/user-location", () => ({ getUserLocation: () => null, setUserLocation: vi.fn() }));

let answerStats;
vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn((path) => {
      if (path === "/stats") return new Promise((resolve) => { answerStats = resolve; });
      return Promise.resolve({ data: [] });
    }),
  },
}));

const producers = Array.from({ length: 3 }, (_, i) => ({ id: `p${i}` }));

// MEH-4431: the hook keeps the last /stats answer for the life of its module
// (statsMemo, one per document in the browser). Each case loads the module
// afresh, so no case sees an answer another case gave; the case about a later
// visit gives that earlier answer itself.
let api;
let useHomePage;

beforeEach(async () => {
  window.history.replaceState(null, "", "/");
  window.sessionStorage.clear();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  answerStats = undefined;
  vi.resetModules();
  ({ default: api } = await import("@/lib/api"));
  ({ useHomePage } = await import("@/lib/use-home-page"));
});
afterEach(() => vi.restoreAllMocks());

describe("useHomePage stats from the server shell (MEH-4063)", () => {
  it("control: with no server stats the first render is the loading state", () => {
    const { result } = renderHook(() => useHomePage({ initialProducers: producers, initialCategories: [] }));
    expect(result.current.statsLoaded).toBe(false);
    expect(result.current.communityProducersCount).toBeNull();
  });

  it("server stats are the first render, and the /stats read still replaces them", async () => {
    const { result } = renderHook(() =>
      useHomePage({
        initialProducers: producers,
        initialCategories: [],
        initialStats: { producers_count: 42, categories_count: 7 },
      }),
    );
    // No flush: this is the mount commit, with /stats still unanswered.
    expect(result.current.statsLoaded).toBe(true);
    expect(result.current.statsProducersCount).toBe(42);
    expect(result.current.communityProducersCount).toBe(42);
    expect(api.get.mock.calls.some(([path]) => path === "/stats")).toBe(true);

    await act(async () => {
      answerStats({ data: { producers_count: 50, categories_count: 7 } });
      await Promise.resolve();
    });
    expect(result.current.statsProducersCount).toBe(50);
    expect(result.current.communityProducersCount).toBe(50);
  });

  it("a later visit in the same tab opens on the browser's fresher answer, not the cached shell", async () => {
    // The first visit: /stats answers 50 while the shell said 42.
    const { unmount: leaveFirstVisit } = renderHook(() =>
      useHomePage({ initialProducers: producers, initialCategories: [], initialStats: { producers_count: 42, categories_count: 7 } }),
    );
    await act(async () => {
      answerStats({ data: { producers_count: 50, categories_count: 7 } });
      await Promise.resolve();
    });
    leaveFirstVisit();

    // The later visit, same module (same tab), the same cached shell.
    const { result } = renderHook(() =>
      useHomePage({ initialProducers: producers, initialCategories: [], initialStats: { producers_count: 42, categories_count: 7 } }),
    );
    expect(result.current.statsProducersCount).toBe(50);
  });
});


it("never substitutes a nonzero filtered list for a missing or zero global count", async () => {
  const { result } = renderHook(() =>
    useHomePage({ initialProducers: producers, initialCategories: [], initialProducersTotal: 9 }),
  );
  await act(async () => {
    answerStats({ data: { producers_count: 0, categories_count: 0 } });
    await Promise.resolve();
  });
  expect(result.current.statsProducersCount).toBe(9);
  expect(result.current.communityProducersCount).toBeNull();
});

it("only requests GPS once and then reopens location after denial", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, "geolocation");
  const getCurrentPosition = vi.fn((_success, error) => error({ code: 1 }));
  Object.defineProperty(navigator, "geolocation", { value: { getCurrentPosition }, configurable: true });
  try {
    const { result } = renderHook(() => useHomePage({ initialProducers: producers, initialCategories: [] }));
    expect(getCurrentPosition).not.toHaveBeenCalled();
    // handleNearMe returns a Promise that settles after the GPS answer.
    await act(async () => { await result.current.handleNearMe(); });
    expect(result.current.locationModalOpen).toBe(true);
    expect(result.current.geoLoading).toBe(false);
    expect(getCurrentPosition).toHaveBeenCalledOnce();
  } finally {
    if (descriptor) Object.defineProperty(navigator, "geolocation", descriptor);
    else delete navigator.geolocation;
  }
});
