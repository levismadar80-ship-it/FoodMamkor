/**
 * MEH-2863 · v1.5.47 — home is kept alive on Back (cacheComponents → React
 * <Activity>), so its mount effect runs again when it is shown again. Since
 * MEH-3080 «צפית לאחרונה» is on home from three views, and the business she
 * just opened is in storage by then: re-reading it on the reshow grew the strip
 * and moved the page under her finger (262px on WebKit 390,
 * 58-back-keeps-the-list, train 11 run 12/12). The reshow keeps the strip she
 * left; the next visit reads storage again.
 */
import { Activity } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";

let recentIds = [];
vi.mock("@/lib/recently-viewed", async (importOriginal) => ({
  ...(await importOriginal()),
  getRecentlyViewedIds: () => recentIds,
  forgetRecentlyViewed: vi.fn(),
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
vi.mock("@/lib/friday-mode", () => ({ isFridayMode: () => false }));
vi.mock("@/lib/featured-producer", () => ({ selectFeaturedProducer: () => null }));
vi.mock("@/lib/toast", () => ({ showToast: { info: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/user-location", () => ({ getUserLocation: () => null, setUserLocation: vi.fn() }));
vi.mock("@/lib/schemas", async (importOriginal) => ({
  ...(await importOriginal()),
  ProducerDetailSchema: { safeParse: (data) => ({ success: true, data }) },
}));
vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn((path, config) => {
      const m = /^\/producers\/(.+)$/.exec(path);
      // The backend allows owners/admins to preview a test record with a
      // credential, but the anonymous public UUID response is a 404.
      if (path === "/producers/internal-preview" && config?._noAuth) {
        return Promise.reject({ response: { status: 404 } });
      }
      return Promise.resolve({ data: m ? { id: m[1], name: m[1] } : [] });
    }),
  },
}));

import api from "@/lib/api";
import { forgetRecentlyViewed } from "@/lib/recently-viewed";
import { useHomePage } from "@/lib/use-home-page";

const producers = Array.from({ length: 3 }, (_, i) => ({ id: `p${i}` }));
const detailCalls = () => api.get.mock.calls.filter(([path]) => /^\/producers\/.+/.test(path)).length;

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  window.sessionStorage.clear();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  api.get.mockClear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function mountInActivity() {
  let mode = "visible";
  const wrapper = ({ children }) => <Activity mode={mode}>{children}</Activity>;
  const view = renderHook(() => useHomePage({ initialProducers: producers, initialCategories: [] }), { wrapper });
  const setMode = async (next) => {
    mode = next;
    await act(async () => view.rerender());
  };
  return { ...view, setMode };
}

describe("home shown again (Back) keeps «צפית לאחרונה» as she left it", () => {
  it("a business opened in between does not join the strip above the list", async () => {
    recentIds = ["a", "c", "d"];
    const { result, setMode } = mountInActivity();
    await waitFor(() => expect(result.current.recentlyViewed.map((p) => p.id)).toEqual(["a", "c", "d"]));
    expect(result.current.recentlyViewedSettled).toBe(true);
    const before = detailCalls();

    // she opens business «b» (pushRecentlyViewed) and comes Back
    await setMode("hidden");
    recentIds = ["b", "a", "c", "d"];
    await setMode("visible");
    await act(async () => {
      await Promise.resolve();
    });

    expect(detailCalls()).toBe(before);
    expect(result.current.recentlyViewed.map((p) => p.id)).toEqual(["a", "c", "d"]);
    expect(result.current.recentlyViewedSettled).toBe(true);
  });

  it("an empty strip stays empty on Back, so nothing appears above the list", async () => {
    recentIds = [];
    const { result, setMode } = mountInActivity();
    await waitFor(() => expect(result.current.recentlyViewedSettled).toBe(true));

    await setMode("hidden");
    recentIds = ["b", "c", "d"];
    await setMode("visible");
    await act(async () => {
      await Promise.resolve();
    });

    expect(detailCalls()).toBe(0);
    expect(result.current.recentlyViewed).toEqual([]);
  });

  it("loads public history without credentials and forgets an internal preview", async () => {
    recentIds = ["internal-preview", "a", "b"];
    const { result } = mountInActivity();
    await waitFor(() => expect(result.current.recentlyViewedSettled).toBe(true));
    expect(api.get).toHaveBeenCalledWith("/producers/internal-preview", {
      _noAuth: true, skipAuthRefresh: true,
    });
    expect(result.current.recentlyViewed.map((p) => p.id)).toEqual(["a", "b"]);
    expect(forgetRecentlyViewed).toHaveBeenCalledWith(["internal-preview"]);
  });

  it("one or two views show nothing, so nothing is fetched for them", async () => {
    recentIds = ["a", "b"];
    const { result } = mountInActivity();
    await waitFor(() => expect(result.current.recentlyViewedSettled).toBe(true));
    expect(detailCalls()).toBe(0);
    expect(result.current.recentlyViewed).toEqual([]);
  });

  it("control: a fresh mount (the next visit) reads storage", async () => {
    recentIds = ["b", "a", "c"];
    const { result } = mountInActivity();
    await waitFor(() => expect(result.current.recentlyViewed.map((p) => p.id)).toEqual(["b", "a", "c"]));
  });
});
