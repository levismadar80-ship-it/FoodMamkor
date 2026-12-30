import { act, renderHook, waitFor } from "@testing-library/react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { discoveryApiScope, discoveryListHref, producersToMapQuery, readDiscoveryScope, readHomeSearchScope, scopedHomeSearchHref } from "@/lib/filter-url";
import { useMapFilters } from "@/app/[locale]/map/state/useMapFilters";
import { regionCities } from "@/lib/region-pages";
import { useProducersFeed } from "@/app/[locale]/map/state/useProducersFeed";

const get = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ default: { get } }));
vi.mock("@/lib/toast", () => ({ showToast: { error: vi.fn() } }));
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));

const scope = { city: "חיפה", intent: "delivery", days: ["שישי", "חמישי"], text: "לחם מחמצת", categoryIds: ["7"], orderDate: "" };
const apiScope = { delivery_city: "חיפה", delivery_days: ["שישי", "חמישי"], q: "לחם מחמצת", category: ["7"] };
const mapQuery = () => producersToMapQuery({ scope, chips: { site_orders: true } });
const mapScope = (qs) => readDiscoveryScope(new URLSearchParams(qs), { nearby: true });
function renderMap(loadProducers) {
  return renderHook(() => useMapFilters({
    allProducers: [], categories: [], loadProducers, userCity: "חיפה",
    setUserCity: vi.fn(), onNeedCity: vi.fn(),
  }));
}

// The dates below are inside the 60 days a link may ask for (MEH-4074).
beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T10:00:00Z") }); });
afterAll(() => { vi.useRealTimers(); });
beforeEach(() => {
  window.history.replaceState(null, "", "/map");
  get.mockReset();
});
describe("one committed search in list and map", () => {
  it("round-trips delivery scope and exact category ids without including sensitive or viewport state", () => {
    const qs = producersToMapQuery({ scope: { ...scope, lat: 32, lng: 34, address: "not for URL" }, categoryKeys: ["bread"], chips: { site_orders: true } });
    expect(discoveryApiScope(mapScope(qs))).toEqual(apiScope);
    const list = new URL(discoveryListHref(mapScope(qs), { site_orders: true }), "https://fixture.invalid");
    expect(discoveryApiScope(readDiscoveryScope(list.searchParams))).toEqual(apiScope);
    expect(list.searchParams.get("site_orders")).toBe("1");
    expect(qs).not.toMatch(/(?:lat|lng|address|bounds)=/);
  });

  it("keeps the general map's geographic city distinct and ignores unsupported days/invalid dates", () => {
    const q = new URLSearchParams({ city: "חיפה", delivery_days: "שישי", order_date: "2026-02-30" });
    expect(discoveryApiScope(mapScope(q))).toEqual({ near_city: "חיפה" });
    q.set("city_intent", "delivery");
    expect(discoveryApiScope(mapScope(q))).toEqual({ delivery_city: "חיפה", delivery_days: ["שישי"] });
    q.set("order_date", "2026-12-25");
    // An old ?order_date= link still opens; the date is sent under its one name.
    expect(discoveryApiScope(mapScope(q))).toEqual({ delivery_city: "חיפה", available_on: "2026-12-25" });
    q.set("available_on", "2026-12-01"); // past: no date, so an old day in the link filters again
    expect(discoveryApiScope(mapScope(q))).toEqual({ delivery_city: "חיפה", delivery_days: ["שישי"] });
    q.set("available_on", "2026-12-26");
    expect(discoveryApiScope(mapScope(q))).toEqual({ delivery_city: "חיפה", available_on: "2026-12-26" });
  });

  it("carries existing categories and attribute chips when starting a keyword search at home", () => {
    const home = new URLSearchParams({ city: "חיפה", category: "7", day: "שישי", site_orders: "1", utm_source: "not forwarded" });
    const to = new URL(scopedHomeSearchHref("לחם", readHomeSearchScope(home)), "https://fixture.invalid");
    expect(Object.fromEntries(to.searchParams)).toEqual({ q: "לחם", city: "חיפה", category: "7", delivery_days: "שישי", site_orders: "1" });
  });

  it("uses the same API constraints on first fetch, interactions and area search", async () => {
    window.history.replaceState(null, "", "/map" + mapQuery());
    get.mockResolvedValue({ data: [] });
    renderHook(() => useProducersFeed({ readInitialParams: () => ({ site_orders: true }) }));
    await waitFor(() => expect(get).toHaveBeenCalledWith("/producers", { params: { ...apiScope, site_orders: true } }));
    const load = vi.fn();
    const { result } = renderMap(load);
    expect(result.current.buildParams(undefined, { min_lat: 32 })).toEqual({ ...apiScope, site_orders: true, min_lat: 32 });
    act(() => result.current.updateDiscovery({ orderDate: "2026-12-25", days: [] }));
    const dated = { ...apiScope };
    delete dated.delivery_days;
    expect(load.mock.lastCall[0]).toEqual({ ...dated, site_orders: true, available_on: "2026-12-25" });
    expect(mapScope(window.location.search)).toMatchObject({ days: [], orderDate: "2026-12-25" });
    act(() => result.current.updateDiscovery({ orderDate: "" }));
    act(() => result.current.handleCityFilter(""));
    expect(load.mock.lastCall[0]).toEqual({ q: "לחם מחמצת", category: ["7"], site_orders: true });
  });

  it("doesn't turn generic delivery into a sticky city intent after a refresh", () => {
    window.history.replaceState(null, "", "/map?has_delivery=1&city=" + encodeURIComponent("חיפה"));
    const load = vi.fn();
    const { result } = renderMap(load);
    expect(result.current.buildParams()).toMatchObject({ delivery_city: "חיפה" });
    act(() => result.current.onToggleChipClick("has_delivery"));
    expect(load.mock.lastCall[0]).toEqual({ near_city: "חיפה" });
    expect(new URLSearchParams(window.location.search).has("city_intent")).toBe(false);
  });
});

it("carries the selected pickup town from Home search to the list and map without inventing a delivery promise", () => {
  const home = readHomeSearchScope("city=חיפה&city_intent=nearby&pickup_points=1");
  const link = new URL(scopedHomeSearchHref("לחם", home), "https://fixture.invalid");
  expect(link.searchParams.get("pickup_points")).toBe("1");
  expect(readDiscoveryScope(link.searchParams)).toMatchObject({ city: "חיפה", intent: "nearby" });
  expect(discoveryApiScope(readDiscoveryScope(link.searchParams))).toEqual({ near_city: "חיפה", q: "לחם" });
  expect(mapScope(producersToMapQuery({ scope: home, chips: home.chips }))).toMatchObject({ city: "חיפה", intent: "nearby" });
  expect(readDiscoveryScope(new URLSearchParams("city=חיפה&delivery=1"))).toMatchObject({ intent: "delivery" });
});

// MEH-4467: a region page opens the map on its own region.
describe("a region in the map's link", () => {
  const north = regionCities("north");

  it("is read on the map only, a known region only, and a city wins over it", () => {
    expect(discoveryApiScope(mapScope("region=north&category=7"))).toEqual({ cities: north, category: ["7"] });
    expect(discoveryApiScope(mapScope("region=nowhere"))).toEqual({});
    expect(discoveryApiScope(mapScope("region=north&city=חיפה"))).toEqual({ near_city: "חיפה" });
    expect(discoveryApiScope(readDiscoveryScope(new URLSearchParams("region=north")))).toEqual({});
    expect(discoveryListHref(mapScope("region=north&category=7"))).toBe("/producers?category=7");
  });

  it("is kept in the address, survives a filter, and goes when a city is picked", () => {
    window.history.replaceState(null, "", "/map?region=north");
    const load = vi.fn();
    const { result } = renderMap(load);
    expect(result.current.hasActiveFilters).toBe(true);
    expect(window.location.search).toBe("?region=north");
    act(() => result.current.onToggleChipClick("site_orders"));
    expect(load.mock.lastCall[0]).toEqual({ cities: north, site_orders: true });
    act(() => result.current.handleCityFilter("חיפה"));
    expect(load.mock.lastCall[0]).toEqual({ near_city: "חיפה", site_orders: true });
    expect(new URLSearchParams(window.location.search).has("region")).toBe(false);
    act(() => result.current.handleCityFilter(""));
    expect(load.mock.lastCall[0]).toEqual({ site_orders: true });
  });

  it("is removed by its own chip", () => {
    window.history.replaceState(null, "", "/map?region=north");
    const load = vi.fn();
    const { result } = renderMap(load);
    act(() => result.current.updateDiscovery({ region: "" }));
    expect(load.mock.lastCall[0]).toEqual({});
    expect(window.location.search).toBe("");
  });
});
