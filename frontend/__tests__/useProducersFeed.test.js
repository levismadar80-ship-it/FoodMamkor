import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import { useProducersFeed } from "@/app/[locale]/map/state/useProducersFeed";

// MEH-779: the map producers fetch is now Zod-validated. These cases prove
// a valid payload hydrates the feed AND a malformed payload degrades to the
// existing error state (empty list + toast) instead of crashing the map.
vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
vi.mock("@/lib/toast", () => ({
  showToast: { error: vi.fn(), info: vi.fn(), success: vi.fn() },
}));
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));

const validProducers = [
  { id: 1, name: "מאפיית אורה", lat: 32.1, lng: 34.8, images: [] },
  { id: 2, name: "דבש הגליל", city: "צפת" },
];

// api.get is hit for both /categories (on mount) and /producers (loadProducers).
function routeProducers(producersResult) {
  api.get.mockImplementation((url) => {
    if (url === "/producers") return producersResult();
    return Promise.resolve({ data: [] }); // /categories etc.
  });
}

describe("useProducersFeed — MEH-779 response validation", () => {
  beforeEach(() => {
    api.get.mockReset();
    showToast.error.mockClear();
  });

  it("valid response hydrates the feed (no error toast)", async () => {
    routeProducers(() => Promise.resolve({ data: validProducers }));
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(result.current.allProducers).toHaveLength(2));
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it("malformed response does NOT drop the page — empty list + toast", async () => {
    // name must be a string; a number fails the schema → safeParse rejects.
    routeProducers(() => Promise.resolve({ data: [{ id: 1, name: 123 }] }));
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(showToast.error).toHaveBeenCalled());
    expect(result.current.allProducers).toEqual([]);
  });

  it("non-array payload falls back to empty + toast", async () => {
    routeProducers(() => Promise.resolve({ data: { oops: "not an array" } }));
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(showToast.error).toHaveBeenCalled());
    expect(result.current.allProducers).toEqual([]);
  });

  it("network failure falls back to empty + toast", async () => {
    routeProducers(() => Promise.reject(new Error("network")));
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(showToast.error).toHaveBeenCalled());
    expect(result.current.allProducers).toEqual([]);
  });
});

// MEH-1054 (MAP-16): the additive `loading` flag drives the bottom-sheet
// skeleton. It must start true (mount effect fetches immediately), clear on
// EVERY terminal path (data / malformed / network error — a stuck skeleton
// over the error state would hide the toast'd empty list), and re-arm when
// loadProducers refetches.
describe("useProducersFeed — MEH-1054 loading flag", () => {
  beforeEach(() => {
    api.get.mockReset();
    showToast.error.mockClear();
  });

  it("starts true, clears after a successful load", async () => {
    let resolveProducers;
    routeProducers(
      () => new Promise((resolve) => { resolveProducers = resolve; })
    );
    const { result } = renderHook(() => useProducersFeed());
    expect(result.current.loading).toBe(true);
    await act(async () => {
      resolveProducers({ data: validProducers });
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.allProducers).toHaveLength(2);
  });

  it("clears on network failure (skeleton must not stick over the error state)", async () => {
    routeProducers(() => Promise.reject(new Error("network")));
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(showToast.error).toHaveBeenCalled();
  });

  it("clears on malformed payload", async () => {
    routeProducers(() => Promise.resolve({ data: [{ id: 1, name: 123 }] }));
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.allProducers).toEqual([]);
  });

  it("re-arms on a loadProducers refetch, then clears again", async () => {
    routeProducers(() => Promise.resolve({ data: validProducers }));
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(result.current.loading).toBe(false));

    let resolveSecond;
    routeProducers(
      () => new Promise((resolve) => { resolveSecond = resolve; })
    );
    act(() => {
      result.current.loadProducers({ category: 5 });
    });
    expect(result.current.loading).toBe(true);
    await act(async () => {
      resolveSecond({ data: validProducers });
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
  });
});

// MEH-3198: a failed load is not "no businesses". The feed reports it, the
// list shows «נסו שוב», and a retry repeats the newest call.
// DISCRIMINATION: before MEH-3198 the hook returned no loadError / retry, so
// every case below fails on `undefined`.
describe("useProducersFeed — MEH-3198 load error + retry", () => {
  beforeEach(() => {
    api.get.mockReset();
    showToast.error.mockClear();
  });

  it("network failure sets loadError; a successful retry clears it", async () => {
    let fail = true;
    routeProducers(() => (fail ? Promise.reject(new Error("network")) : Promise.resolve({ data: validProducers })));
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(result.current.loadError).toBe(true));
    fail = false;
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.allProducers).toHaveLength(2));
    expect(result.current.loadError).toBe(false);
  });

  it("a malformed payload also sets loadError", async () => {
    routeProducers(() => Promise.resolve({ data: [{ id: 1, name: 123 }] }));
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(result.current.loadError).toBe(true));
  });

  it("a failed retry keeps the error state", async () => {
    routeProducers(() => Promise.reject(new Error("network")));
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(result.current.loadError).toBe(true));
    act(() => result.current.retry());
    await waitFor(() => expect(showToast.error).toHaveBeenCalledTimes(2));
    expect(result.current.loadError).toBe(true);
  });

  it("retry repeats the newest call's params", async () => {
    routeProducers(() => Promise.reject(new Error("network")));
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(result.current.loadError).toBe(true));
    act(() => result.current.loadProducers({ has_delivery: true }));
    await waitFor(() => expect(showToast.error).toHaveBeenCalledTimes(2));
    act(() => result.current.retry());
    await waitFor(() => expect(showToast.error).toHaveBeenCalledTimes(3));
    const producerCalls = api.get.mock.calls.filter(([url]) => url === "/producers");
    expect(producerCalls.at(-1)[1]).toEqual({ params: { has_delivery: true } });
  });
});

// MEH-3198 review: «חפשו באזור זה» goes through the feed (loadArea), so it
// takes a latest-wins ticket like every other list load, is Zod-checked, and
// «נסו שוב» after it repeats the same area search.
// DISCRIMINATION: before this change the feed had no loadArea (TypeError on
// every case); with loadArea but no ticket, the four race cases go red; with
// no safeParse, the malformed case goes red; with retry still replaying only
// loadProducers params, the retry case goes red.
describe("useProducersFeed — MEH-3198 area search (loadArea)", () => {
  const AREA = { lat: 32.1, lng: 34.8, radius_km: 5, require_physical: true };
  const areaRows = [{ id: 9, name: "שדה ירוק", lat: 32.1, lng: 34.8 }];
  let pending;

  // Every /producers call gets its own deferred, settled by the test in any order.
  function deferProducers() {
    pending = [];
    api.get.mockImplementation((url, opts) => {
      if (url !== "/producers") return Promise.resolve({ data: [] });
      let resolve, reject;
      const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
      pending.push({ params: opts?.params, resolve, reject });
      return promise;
    });
  }

  async function mountSettled() {
    deferProducers();
    const hook = renderHook(() => useProducersFeed());
    await act(async () => pending[0].resolve({ data: validProducers }));
    await waitFor(() => expect(hook.result.current.allProducers).toHaveLength(2));
    return hook;
  }

  beforeEach(() => {
    api.get.mockReset();
    showToast.error.mockClear();
  });

  it("older area search fails after a newer chip load succeeded → rows and no error stay", async () => {
    const { result } = await mountSettled();
    act(() => result.current.loadArea(AREA));
    act(() => result.current.loadProducers({ has_delivery: true }));
    const [, area, chip] = pending;
    await act(async () => chip.resolve({ data: validProducers }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => area.reject(new Error("network")));
    expect(result.current.loadError).toBe(false);
    expect(result.current.allProducers).toHaveLength(2);
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it("older area search fails after a newer area search succeeded → the newer rows stay", async () => {
    const { result } = await mountSettled();
    act(() => result.current.loadArea(AREA));
    act(() => result.current.loadArea({ ...AREA, lat: 31.5 }));
    const [, older, newer] = pending;
    await act(async () => newer.resolve({ data: areaRows }));
    await waitFor(() => expect(result.current.allProducers.map((p) => p.id)).toEqual([9]));
    await act(async () => older.reject(new Error("network")));
    expect(result.current.loadError).toBe(false);
    expect(result.current.allProducers.map((p) => p.id)).toEqual([9]);
  });

  it("older area search succeeds after a newer chip load failed → the error stays, no stale rows", async () => {
    const { result } = await mountSettled();
    act(() => result.current.loadArea(AREA));
    act(() => result.current.loadProducers({ has_delivery: true }));
    const [, area, chip] = pending;
    await act(async () => chip.reject(new Error("network")));
    await waitFor(() => expect(result.current.loadError).toBe(true));
    await act(async () => area.resolve({ data: areaRows }));
    expect(result.current.loadError).toBe(true);
    expect(result.current.allProducers).toEqual([]);
  });

  it("older chip load succeeds after a newer area search failed → the error stays", async () => {
    const { result } = await mountSettled();
    act(() => result.current.loadProducers({ has_delivery: true }));
    act(() => result.current.loadArea(AREA));
    const [, chip, area] = pending;
    await act(async () => area.reject(new Error("network")));
    await waitFor(() => expect(result.current.loadError).toBe(true));
    await act(async () => chip.resolve({ data: validProducers }));
    expect(result.current.loadError).toBe(true);
    expect(result.current.allProducers).toEqual([]);
    // The chip load it superseded must not leave the skeleton stuck either.
    expect(result.current.loading).toBe(false);
  });

  it("a successful area search writes its rows and ends a previous error", async () => {
    deferProducers();
    const { result } = renderHook(() => useProducersFeed());
    await act(async () => pending[0].reject(new Error("network")));
    await waitFor(() => expect(result.current.loadError).toBe(true));
    act(() => result.current.loadArea(AREA));
    await act(async () => pending[1].resolve({ data: areaRows }));
    await waitFor(() => expect(result.current.allProducers.map((p) => p.id)).toEqual([9]));
    expect(result.current.loadError).toBe(false);
    expect(pending[1].params).toEqual(AREA);
  });

  it("a malformed area response is a load failure, not rows", async () => {
    const { result } = await mountSettled();
    act(() => result.current.loadArea(AREA));
    await act(async () => pending[1].resolve({ data: [{ id: 1, name: 123 }] }));
    await waitFor(() => expect(result.current.loadError).toBe(true));
    expect(result.current.allProducers).toEqual([]);
    expect(showToast.error).toHaveBeenCalledTimes(1);
  });

  it("«נסו שוב» after a failed area search repeats that area search", async () => {
    const { result } = await mountSettled();
    act(() => result.current.loadProducers({ has_delivery: true }));
    await act(async () => pending[1].resolve({ data: validProducers }));
    act(() => result.current.loadArea(AREA));
    await act(async () => pending[2].reject(new Error("network")));
    await waitFor(() => expect(result.current.loadError).toBe(true));
    act(() => result.current.retry());
    expect(pending).toHaveLength(4);
    expect(pending[3].params).toEqual(AREA);
    await act(async () => pending[3].resolve({ data: areaRows }));
    await waitFor(() => expect(result.current.allProducers.map((p) => p.id)).toEqual([9]));
    expect(result.current.loadError).toBe(false);
  });
});

// MEH-3908: leaving /map cancels the /producers request in flight, and WebKit
// reports that as axios "Network Error" (WebKit nightly 26/11, auth.spec.ts:129).
// It is not a failed load: no console.error, no toast, no error state. A real
// network failure, an HTTP error and a malformed payload still are.
describe("useProducersFeed — MEH-3908 request cancelled by leaving the page", () => {
  const networkError = () => Object.assign(new Error("Network Error"), { isAxiosError: true, response: undefined });
  let consoleError;
  beforeEach(() => {
    api.get.mockReset();
    showToast.error.mockClear();
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => consoleError.mockRestore());

  function heldProducers() {
    let reject;
    routeProducers(() => new Promise((_, r) => { reject = r; }));
    return () => reject;
  }

  it("a network error after beforeunload is not reported", async () => {
    const rejecter = heldProducers();
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(rejecter()).toBeTypeOf("function"));
    act(() => { window.dispatchEvent(new Event("beforeunload")); });
    await act(async () => { rejecter()(networkError()); });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(showToast.error).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
    expect(result.current.loadError).toBe(false);
  });

  it("a network error after pagehide alone (WebKit can skip beforeunload) is not reported", async () => {
    const rejecter = heldProducers();
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(rejecter()).toBeTypeOf("function"));
    act(() => { window.dispatchEvent(new Event("pagehide")); });
    await act(async () => { rejecter()(networkError()); });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(showToast.error).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("a failure that answers after an in-app route change (hook unmounted) does not toast on the next page", async () => {
    const rejecter = heldProducers();
    const { unmount } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(rejecter()).toBeTypeOf("function"));
    unmount();
    await act(async () => { rejecter()(Object.assign(new Error("Request failed with status code 500"), { isAxiosError: true, response: { status: 500 } })); });
    expect(showToast.error).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("a deep link's chained filtered load is not started while leaving the page", async () => {
    let reject;
    api.get.mockImplementation((url) => {
      if (url === "/producers") return new Promise((_, r) => { reject = r; });
      return Promise.resolve({ data: [] });
    });
    renderHook(() => useProducersFeed({ readInitialParams: () => ({ has_delivery: 1 }) }));
    await waitFor(() => expect(reject).toBeTypeOf("function"));
    act(() => { window.dispatchEvent(new Event("beforeunload")); });
    await act(async () => { reject(networkError()); });
    expect(api.get.mock.calls.filter(([url]) => url === "/producers")).toHaveLength(1);
  });

  it("the same network error with no beforeunload is reported", async () => {
    const rejecter = heldProducers();
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(rejecter()).toBeTypeOf("function"));
    await act(async () => { rejecter()(networkError()); });
    await waitFor(() => expect(result.current.loadError).toBe(true));
    await waitFor(() => expect(showToast.error).toHaveBeenCalledTimes(1));
    expect(consoleError).toHaveBeenCalledTimes(1);
  });

  // MEH-3908 (13/12): WebKit can deliver the cancelled request's Network
  // Error BEFORE beforeunload / pagehide (blocking iPhone run 49130231654,
  // auth.spec «/he»). The log and toast wait a short beat and read the flags
  // again, so a page that starts leaving inside that beat stays silent.
  it("a network error that arrives just before pagehide is not reported", async () => {
    const rejecter = heldProducers();
    renderHook(() => useProducersFeed());
    await waitFor(() => expect(rejecter()).toBeTypeOf("function"));
    await act(async () => { rejecter()(networkError()); });
    act(() => { window.dispatchEvent(new Event("pagehide")); });
    await new Promise((r) => setTimeout(r, 300));
    expect(showToast.error).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("an HTTP error after beforeunload is still reported (it got an answer)", async () => {
    const rejecter = heldProducers();
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(rejecter()).toBeTypeOf("function"));
    act(() => { window.dispatchEvent(new Event("beforeunload")); });
    await act(async () => {
      rejecter()(Object.assign(new Error("Request failed with status code 500"), { isAxiosError: true, response: { status: 500 } }));
    });
    await waitFor(() => expect(result.current.loadError).toBe(true));
    expect(showToast.error).toHaveBeenCalledTimes(1);
  });

  it("pageshow after a cancelled navigation brings reporting back", async () => {
    const rejecter = heldProducers();
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(rejecter()).toBeTypeOf("function"));
    act(() => {
      window.dispatchEvent(new Event("beforeunload"));
      window.dispatchEvent(new Event("pageshow"));
    });
    await act(async () => { rejecter()(networkError()); });
    await waitFor(() => expect(result.current.loadError).toBe(true));
    await waitFor(() => expect(showToast.error).toHaveBeenCalledTimes(1));
  });

  it("the next request after beforeunload brings reporting back", async () => {
    routeProducers(() => Promise.resolve({ data: [] }));
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => { window.dispatchEvent(new Event("beforeunload")); });
    routeProducers(() => Promise.reject(networkError()));
    await act(async () => { result.current.loadArea({ lat: 32, lng: 35 }); });
    await waitFor(() => expect(result.current.loadError).toBe(true));
    await waitFor(() => expect(showToast.error).toHaveBeenCalledTimes(1));
  });
});

describe("useProducersFeed — MEH-4694 walks every /producers page", () => {
  beforeEach(() => {
    api.get.mockReset();
    showToast.error.mockClear();
  });

  it("joins the pages named by X-Next-Cursor, so a business past the first 100 is on the map", async () => {
    const page1 = Array.from({ length: 100 }, (_, i) => ({ id: i + 1, name: `עסק ${i + 1}` }));
    const page2 = [{ id: 101, name: "עסק 101" }];
    api.get.mockImplementation((url, config) => {
      if (url !== "/producers") return Promise.resolve({ data: [] });
      if (config?.params?.cursor === "c2") return Promise.resolve({ data: page2, headers: {} });
      return Promise.resolve({ data: page1, headers: { "x-next-cursor": "c2" } });
    });
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(result.current.allProducers).toHaveLength(101));
    expect(result.current.allProducers.at(-1).id).toBe(101);
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it("rejects, not a partial list, when the cursor is still there after MAX_FEED_PAGES", async () => {
    const { getAllProducerPages, MAX_FEED_PAGES, FeedIncompleteError } = await import(
      "@/app/[locale]/map/state/useProducersFeed"
    );
    let n = 0;
    api.get.mockImplementation(() => {
      n += 1;
      return Promise.resolve({ data: [{ id: n, name: `עסק ${n}` }], headers: { "x-next-cursor": `c${n}` } });
    });
    await expect(getAllProducerPages({})).rejects.toBeInstanceOf(FeedIncompleteError);
    expect(api.get).toHaveBeenCalledTimes(MAX_FEED_PAGES);
  });

  it("rejects when the server repeats a cursor (a loop), after one repeat", async () => {
    const { getAllProducerPages, FeedIncompleteError } = await import(
      "@/app/[locale]/map/state/useProducersFeed"
    );
    api.get.mockResolvedValue({ data: [{ id: 1, name: "עסק" }], headers: { "x-next-cursor": "same" } });
    await expect(getAllProducerPages({})).rejects.toBeInstanceOf(FeedIncompleteError);
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it("keeps one valid row per business id when pages overlap", async () => {
    api.get.mockImplementation((url, config) => {
      if (url !== "/producers") return Promise.resolve({ data: [] });
      if (config?.params?.cursor === "c2") {
        return Promise.resolve({ data: [{ id: 2, name: "שני" }, { id: 3, name: "שלישי" }], headers: {} });
      }
      return Promise.resolve({ data: [{ id: 1, name: "ראשון" }, { id: 2, name: "שני" }], headers: { "x-next-cursor": "c2" } });
    });
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(result.current.allProducers.map((p) => p.id)).toEqual([1, 2, 3]));
    expect(result.current.catalogSnapshot.map((p) => p.id)).toEqual([1, 2, 3]);
  });

  it("an invalid first row never hides a valid same-id row on the next page", async () => {
    api.get.mockImplementation((url, config) => {
      if (url !== "/producers") return Promise.resolve({ data: [] });
      if (config?.params?.cursor === "c2") return Promise.resolve({ data: [{ id: 1, name: "תקין" }] });
      return Promise.resolve({ data: [{ id: 1, name: 41 }], headers: { "x-next-cursor": "c2" } });
    });
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(result.current.allProducers.map((p) => p.name)).toEqual(["תקין"]));
    expect(result.current.catalogSnapshot.map((p) => p.name)).toEqual(["תקין"]);
    expect(result.current.loadError).toBe(false);
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it("rows with no id are not deduped away, so the schema check still rejects them", async () => {
    const { getAllProducerPages } = await import("@/app/[locale]/map/state/useProducersFeed");
    api.get.mockResolvedValue({ data: [{ name: "א" }, { name: "ב" }], headers: {} });
    const r = await getAllProducerPages({});
    expect(r.data).toHaveLength(2);
  });

  it("an incomplete feed is the error state, not a partial list or authoritative snapshot", async () => {
    api.get.mockImplementation((url) => {
      if (url !== "/producers") return Promise.resolve({ data: [] });
      return Promise.resolve({ data: [{ id: 1, name: "עסק" }], headers: { "x-next-cursor": "same" } });
    });
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(result.current.loadError).toBe(true));
    expect(result.current.allProducers).toEqual([]);
    expect(result.current.catalogSnapshot).toBeNull();
  });
});

describe("useProducersFeed — MEH-4694 a superseded walk stops", () => {
  beforeEach(() => {
    api.get.mockReset();
    showToast.error.mockClear();
  });
  it("asks for no next page once shouldStop says a newer load owns the list, and rejects", async () => {
    const { getAllProducerPages, FeedWalkStopped } = await import("@/app/[locale]/map/state/useProducersFeed");
    api.get.mockResolvedValue({ data: [{ id: 1, name: "עסק" }], headers: { "x-next-cursor": "c" } });
    await expect(getAllProducerPages({}, () => true)).rejects.toBeInstanceOf(FeedWalkStopped);
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it("a newer list load does not cut the snapshot short: the snapshot holds every page", async () => {
    let releasePage2;
    api.get.mockImplementation((url, config) => {
      if (url !== "/producers") return Promise.resolve({ data: [] });
      if (config?.params?.cursor === "c2") {
        return new Promise((res) => { releasePage2 = () => res({ data: [{ id: 2, name: "שני" }], headers: { "x-next-cursor": "c3" } }); });
      }
      if (config?.params?.cursor === "c3") return Promise.resolve({ data: [{ id: 3, name: "שלישי" }], headers: {} });
      if (config?.params?.category) return Promise.resolve({ data: [{ id: 1, name: "ראשון" }], headers: {} });
      return Promise.resolve({ data: [{ id: 1, name: "ראשון" }], headers: { "x-next-cursor": "c2" } });
    });
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(releasePage2).toBeTypeOf("function"));
    await act(async () => { result.current.loadProducers({ category: "bakery" }); });
    await act(async () => { releasePage2(); });
    await waitFor(() => expect(result.current.catalogSnapshot).toHaveLength(3));
    expect(result.current.allProducers.map((p) => p.id)).toEqual([1]);
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it("a superseded list walk is dropped silently: no toast, no error state", async () => {
    let releasePage2;
    api.get.mockImplementation((url, config) => {
      if (url !== "/producers") return Promise.resolve({ data: [] });
      if (config?.params?.cursor === "a2") {
        return new Promise((res) => { releasePage2 = () => res({ data: [{ id: 9, name: "ט" }], headers: { "x-next-cursor": "a3" } }); });
      }
      if (config?.params?.lat) return Promise.resolve({ data: [{ id: 8, name: "ח" }], headers: { "x-next-cursor": "a2" } });
      return Promise.resolve({ data: [{ id: 1, name: "ראשון" }], headers: {} });
    });
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(result.current.allProducers).toHaveLength(1));
    act(() => { result.current.loadArea({ lat: 32, lng: 35 }); });
    await waitFor(() => expect(releasePage2).toBeTypeOf("function"));
    await act(async () => { result.current.loadProducers({}); });
    await act(async () => { releasePage2(); });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(api.get.mock.calls.some(([, c]) => c?.params?.cursor === "a3")).toBe(false);
    expect(result.current.loadError).toBe(false);
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it("an unmounted walk asks for no further page", async () => {
    let releasePage2;
    api.get.mockImplementation((url, config) => {
      if (url !== "/producers") return Promise.resolve({ data: [] });
      if (config?.params?.cursor === "c2") {
        return new Promise((res) => { releasePage2 = () => res({ data: [{ id: 2, name: "שני" }], headers: { "x-next-cursor": "c3" } }); });
      }
      return Promise.resolve({ data: [{ id: 1, name: "ראשון" }], headers: { "x-next-cursor": "c2" } });
    });
    const { unmount } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(releasePage2).toBeTypeOf("function"));
    unmount();
    await act(async () => { releasePage2(); });
    expect(api.get.mock.calls.some(([, c]) => c?.params?.cursor === "c3")).toBe(false);
    expect(showToast.error).not.toHaveBeenCalled();
  });
});

describe("useProducersFeed — MEH-4694 a failed later page", () => {
  beforeEach(() => {
    api.get.mockReset();
    showToast.error.mockClear();
  });
  it("a network error on page 2 is the same error state as on page 1 (no half list)", async () => {
    api.get.mockImplementation((url, config) => {
      if (url !== "/producers") return Promise.resolve({ data: [] });
      if (config?.params?.cursor === "c2") return Promise.reject(new Error("network"));
      return Promise.resolve({ data: [{ id: 1, name: "עסק 1" }], headers: { "x-next-cursor": "c2" } });
    });
    const { result } = renderHook(() => useProducersFeed());
    await waitFor(() => expect(showToast.error).toHaveBeenCalled());
    expect(result.current.allProducers).toEqual([]);
  });
});
