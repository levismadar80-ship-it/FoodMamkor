/**
 * MEH-2598 follow-up (Sapir 30/10): the list and the map are two views of one
 * search — the attribute filters travel between them in the URL.
 *
 *  - lib/filter-url: one write vocabulary (`?<key>=1`), home's alias read too,
 *    axes the receiver does not offer dropped.
 *  - /map: initial chips come from the URL and every toggle is mirrored back.
 *  - /map feed: a deep link fetches the filtered list AFTER the unfiltered
 *    snapshot, so the snapshot can never overwrite it.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";

vi.mock("next-intl", () => ({ useTranslations: () => (k) => k }));

const apiGet = vi.fn();
vi.mock("@/lib/api", () => ({ default: { get: (...a) => apiGet(...a) } }));
vi.mock("@/lib/toast", () => ({ showToast: { error: vi.fn() } }));

import { chipsFromQuery, chipsToQuery, producersToMapQuery, mapFiltersFromQuery } from "@/lib/filter-url";
import { useMapFilters } from "@/app/[locale]/map/state/useMapFilters";
import { useProducersFeed } from "@/app/[locale]/map/state/useProducersFeed";
import { TOGGLE_CHIPS } from "@/lib/map-chips";

const MAP_KEYS = TOGGLE_CHIPS.map((c) => c.key);

describe("lib/filter-url", () => {
  it("reads ?<key>=1 from URLSearchParams and from a server searchParams record", () => {
    expect(chipsFromQuery(new URLSearchParams("site_orders=1&pickup_points=1"), MAP_KEYS)).toEqual({
      site_orders: true,
      pickup_points: true,
    });
    expect(chipsFromQuery({ has_delivery: "1", q: "לחם" }, MAP_KEYS)).toEqual({ has_delivery: true });
  });

  it("accepts home's ?delivery=1 alias for has_delivery", () => {
    expect(chipsFromQuery(new URLSearchParams("delivery=1"), MAP_KEYS)).toEqual({ has_delivery: true });
  });

  it("drops an axis the receiving surface does not offer, and off values", () => {
    expect(chipsFromQuery(new URLSearchParams("site_orders=1&kosher=0"), ["has_delivery"])).toEqual({});
  });

  it("writes one spelling, skips categoryKeys and off axes, and is empty when nothing is on", () => {
    const q = chipsToQuery({ categoryKeys: ["bread"], has_delivery: true, site_orders: true, kosher: false });
    expect(new URLSearchParams(q.slice(1))).toEqual(new URLSearchParams("has_delivery=1&site_orders=1"));
    expect(chipsToQuery({ has_delivery: false })).toBe("");
  });

  it("round-trips: what /producers or home writes is what /map reads", () => {
    const chips = { has_delivery: true, pickup_points: true, site_orders: true };
    expect(chipsFromQuery(new URLSearchParams(chipsToQuery(chips).slice(1)), MAP_KEYS)).toEqual(chips);
  });
});

describe("/map chip state ⇄ URL", () => {
  beforeEach(() => window.history.replaceState(null, "", "/map?utm_source=x"));

  const setup = (search) => {
    if (search !== undefined) window.history.replaceState(null, "", `/map${search}`);
    return renderHook(() =>
      useMapFilters({
        allProducers: [],
        categories: [],
        loadProducers: vi.fn(),
        userCity: "תל אביב",
        setUserCity: vi.fn(),
        setShowCityPicker: vi.fn(),
      }),
    ).result;
  };

  it("starts with the chips the URL carried, pressed", () => {
    const result = setup("?site_orders=1");
    expect(result.current.chipState.site_orders).toBe(true);
    expect(result.current.chipState.has_delivery).toBe(false);
  });

  it("mirrors a toggle into the URL and keeps unrelated params", () => {
    const result = setup();
    act(() => result.current.onToggleChipClick("pickup_points"));
    const sp = new URLSearchParams(window.location.search);
    expect(sp.get("pickup_points")).toBe("1");
    expect(sp.get("utm_source")).toBe("x");
    act(() => result.current.onToggleChipClick("pickup_points"));
    expect(new URLSearchParams(window.location.search).has("pickup_points")).toBe(false);
  });

  it("ignores off values and non-axis params, and leaves them alone", () => {
    const result = setup("?site_orders=0&foo=1");
    expect(result.current.chipState.site_orders).toBe(false);
    expect(new URLSearchParams(window.location.search).get("foo")).toBe("1");
  });

  it("rewrites home's ?delivery=1 alias to the one spelling", () => {
    const result = setup("?delivery=1");
    expect(result.current.chipState.has_delivery).toBe(true);
    const sp = new URLSearchParams(window.location.search);
    expect(sp.get("has_delivery")).toBe("1");
    expect(sp.has("delivery")).toBe(false);
  });
});

describe("/map feed with filters from the URL", () => {
  beforeEach(() => apiGet.mockReset());

  it("fetches the unfiltered snapshot first, then the filtered list, and shows the filtered list", async () => {
    const calls = [];
    apiGet.mockImplementation((path, { params } = {}) => {
      if (path === "/categories") return Promise.resolve({ data: [] });
      calls.push(params);
      const data = params?.site_orders ? [{ id: "f", name: "filtered" }] : [{ id: "a", name: "all" }, { id: "b", name: "b" }];
      return Promise.resolve({ data });
    });
    const { result } = renderHook(() => useProducersFeed({ readInitialParams: () => ({ site_orders: true }) }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[0]).toEqual({});
    expect(calls[1]).toEqual({ site_orders: true });
    await waitFor(() => expect(result.current.allProducers.map((p) => p.id)).toEqual(["f"]));
    expect(result.current.catalogSnapshot.map((p) => p.id)).toEqual(["a", "b"]);
    expect(calls).toHaveLength(2);
  });

  it("still loads the filtered list when the unfiltered snapshot request fails", async () => {
    const calls = [];
    apiGet.mockImplementation((path, { params } = {}) => {
      if (path === "/categories") return Promise.resolve({ data: [] });
      calls.push(params);
      if (path === "/producers" && !params?.site_orders) return Promise.reject(new Error("snapshot down"));
      return Promise.resolve({ data: [{ id: "f", name: "filtered" }] });
    });
    const { result } = renderHook(() => useProducersFeed({ readInitialParams: () => ({ site_orders: true }) }));
    await waitFor(() => expect(result.current.allProducers.map((p) => p.id)).toEqual(["f"]));
    expect(calls).toHaveLength(2);
    expect(result.current.catalogSnapshot).toBeNull();
  });

  it("control: without filters there is one unfiltered fetch and it is the list", async () => {
    const calls = [];
    apiGet.mockImplementation((path, { params } = {}) => {
      if (path === "/categories") return Promise.resolve({ data: [] });
      calls.push(params);
      return Promise.resolve({ data: [{ id: "a", name: "all" }] });
    });
    const { result } = renderHook(() => useProducersFeed({ readInitialParams: () => ({}) }));
    await waitFor(() => expect(result.current.allProducers.map((p) => p.id)).toEqual(["a"]));
    expect(calls).toHaveLength(1);
  });
});

describe("producersToMapQuery (MEH-3075)", () => {
  it("is empty with nothing on", () => {
    expect(producersToMapQuery({})).toBe("");
  });

  it("carries chips and the category GROUP keys, dropping keys /map does not know", () => {
    const q = producersToMapQuery({ chips: { site_orders: true }, categoryKeys: new Set(["bread", "123"]) });
    const sp = new URLSearchParams(q.slice(1));
    expect(sp.get("site_orders")).toBe("1");
    expect(sp.getAll("category_group")).toEqual(["bread"]);
  });

  it("sends a city with has_delivery=1 — /producers' city asks who delivers there", () => {
    const sp = new URLSearchParams(producersToMapQuery({ city: "זכרון יעקב" }).slice(1));
    expect(sp.get("city")).toBe("זכרון יעקב");
    expect(sp.get("has_delivery")).toBe("1");
  });

  it("round-trips through what /map reads", () => {
    const q = producersToMapQuery({ categoryKeys: ["meat"], city: "חדרה" }).slice(1);
    expect(mapFiltersFromQuery(new URLSearchParams(q))).toEqual({ categoryKeys: ["meat"], city: "חדרה" });
    expect(chipsFromQuery(new URLSearchParams(q), MAP_KEYS)).toEqual({ has_delivery: true });
  });
});
