import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import ProducersClient from "@/components/ProducersClient";
import { setUserLocation, clearUserLocation } from "@/lib/user-location";

// MEH-1483: /producers backend-driven sort select (?sort=). Pins:
//  (1) the select renders near the counter, default "daily";
//  (2) picking "rating" writes ?sort=rating to the URL AND threads sort into the
//      refetch (the [sortOrder] effect fetches sorted page 1);
//  (3) a ?sort=rating deep-link hydrates the select + fetches sorted;
//  (4) the default (daily) never sends a sort param — byte-identical to today.

let params = {}; // drives useSearchParams().get / getAll

// MEH-819: ProducersClient now mounts EnSearchNotice, which pulls LanguageToggle
// -> @/i18n/navigation -> next-intl's createNavigation, which imports
// next/navigation for real and fails under the partial mocks in this file.
// Stubbed here; the notice's own contract lives in EnSearchNotice.test.jsx and
// its mount on /producers is pinned in ProducersClientSearch.test.jsx.
vi.mock("@/components/EnSearchNotice", () => ({ default: () => null }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => ({
    get: (k) => (k in params ? params[k] : null),
    getAll: (k) => (k in params ? [params[k]] : []),
  }),
}));
vi.mock("next-intl", () => ({ useLocale: () => "he", useTranslations: (s) => (k) => (s ? `${s}.${k}` : k) }));
vi.mock("next/link", () => ({ default: ({ children, href }) => <a href={href}>{children}</a> }));
vi.mock("@phosphor-icons/react", () => ({
  ArrowsDownUp: () => null, // MEH-4821: «מיון» (ui/SortSelect.jsx)
  ShoppingBagOpen: () => null, // MEH-3080: the surprise-bag sign (SearchOffers.jsx)
  // MEH-3824: offer-switch icons (lib/chip-icons.js)
  Basket: () => null,
  ShoppingBag: () => null, // MEH-4000: site_orders chip icon
  CalendarCheck: () => null, // MEH-4475: open_saturday chip icon
  UsersThree: () => null,
  CookingPot: () => null,
  // MEH-2827 PR 4: the «המליצו על בית עסק» links in the empty states.
  ArrowLeft: (p) => <span {...p} />,
  // MEH-2131: the open-now chip's leading glyph (lib/chip-icons.js). Absent
  // here, the whole suite dies at import with "No \"Clock\" export is defined".
  Clock: (p) => <span {...p} />,
  // Glyphs of the filter row (MEH-2186).
  // This mock is enumerated by hand (a Proxy dereferences the JSX runtime at
  // import time), so a glyph the component imports and this list omits kills
  // the whole file at import with 'No "X" export is defined' — the same trap
  // the MEH-2131 note above records.
  CalendarBlank: (p) => <span {...p} />,
  // MEH-3068: the load-more spinner is ButtonSpinner (CircleNotch).
  CircleNotch: (p) => <span {...p} />,
  CaretUp: (p) => <span {...p} />,
  X: (p) => <span {...p} />,
  Faders: (p) => <span {...p} />,  // MEH-1862 — the "סינון" trigger icon
  MagnifyingGlass: (p) => <span {...p} />,
  MapPin: (p) => <span {...p} />,
  MapTrifold: (p) => <span {...p} />,
  SquaresFour: (p) => <span {...p} />,
  Rows: (p) => <span {...p} />,
  Plant: (p) => <span {...p} />,
  Leaf: (p) => <span {...p} />,
  // MEH-2169: chip-icons.js gained vegetarian -> Carrot and
  // no_added_sugar -> Cube. This mock enumerates exports by hand, so a new
  // glyph in the registry kills the whole suite at import time with
  // 'No "Carrot" export is defined' — not a failing assertion, a dead file.
  Carrot: (p) => <span {...p} />,
  Cube: (p) => <span {...p} />,
  CaretDown: (p) => <span {...p} />,
  SealCheck: (p) => <span {...p} />,
  Truck: (p) => <span {...p} />,
  // MEH-2046: chip-icons maps pickup_points -> Package.
  Package: (p) => <span {...p} />,
  Storefront: () => null, // MEH-2598: chip-icons on_site
  Certificate: (p) => <span {...p} />,
  GrainsSlash: (p) => <span {...p} />,
  Barn: (p) => <span {...p} />,
  Medal: (p) => <span {...p} />,
  HandHeart: (p) => <span {...p} />,
  DropSlash: (p) => <span {...p} />,
  FlowerTulip: (p) => <span {...p} />,
}));
vi.mock("@/components/icons/CategoryIcons", () => {
  const Glyph = (p) => <span {...p} />;
  return {
    CATEGORY_GLYPHS: {},
    Meat: Glyph, FishSimple: Glyph, Cheese: Glyph, Bread: Glyph, OliveOil: Glyph, Hive: Glyph,
  };
});
vi.mock("@/components/Breadcrumb", () => ({ default: () => null }));
// MEH-2233: forwards imagePriority so the first-screen set is observable.
vi.mock("@/components/ProducerCard", () => ({
  default: ({ producer, imagePriority }) => <div data-testid="card" data-id={producer.id} data-priority={imagePriority ?? "lazy"} />,
}));
vi.mock("@/components/ChipScrollRow", () => ({ default: () => null }));
vi.mock("@/components/LocationModal", () => ({ default: () => null }));
vi.mock("@/components/Skeleton", () => ({ SkeletonProducerGrid: () => null }));
vi.mock("@/lib/producer-filters", () => ({
  // MEH-2767: the one chip gate. Identity — these specs do not exercise gating.
  visibleAxisChips: ({ chips }) => chips,
  // MEH-1862: ProducersClient now imports this to attach FilterSheet group
  // metadata, and a partial vi.mock throws on any export it omits (same
  // reason the MEH-1881 names above are stubbed). Identity is the right
  // stub here: these specs never open the sheet, so the group a chip would
  // be filed under is irrelevant, while dropping chips would not be.
  withChipGroups: (chips = []) => chips,
  buildChipParams: () => ({}),
  CHIPS_CONFIG: [],
  CHIPS_DEFAULT: {},
  // MEH-1881: ProducersClient now imports this threshold, and a partial
  // vi.mock throws on any export it omits — so the stub has to carry it
  // even though nothing here exercises the gate. A number keeps the gate
  // arithmetic well-defined; `undefined` would make `n >= undefined`
  // false forever and silently hide the chip in every one of these specs.
  OPEN_NOW_CHIP_MIN: 5,
  // MEH-1881: /producers renders a superset of the shared chip row; these
  // are the names ProducersClient imports. Empty/`{}` keeps these specs
  // chip-agnostic, exactly as CHIPS_CONFIG/CHIPS_DEFAULT did before.
  PRODUCERS_CHIPS_CONFIG: [],
  PRODUCERS_CHIPS_DEFAULT: {},
  // MEH-1934: a partial vi.mock throws on any export the component imports.
  GATED_DIET_KEYS: [],
  visibleGatedDietKeys: () => [],
  // MEH-2131: same rule again — a partial vi.mock throws on any export the
  // component imports. `false` (chip hidden) rather than `true` on purpose:
  // these specs are chip-agnostic, and the pre-MEH-2131 stub above
  // (`CHIPS_CONFIG: []`) already rendered no attribute chips, so hiding keeps
  // them measuring exactly what they measured before.
  openNowChipVisible: () => false,
}));
vi.mock("@/lib/use-user-city", () => ({
  readUserCity: () => null,
  useUserCity: () => ({ setCity: vi.fn(), clearCity: vi.fn() }),
  useUserCityInRender: () => null,
}));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));

const apiGet = vi.fn(() => Promise.resolve({ data: [], headers: { "x-total-count": "1" } }));
vi.mock("@/lib/api", () => ({ default: { get: (...a) => apiGet(...a) } }));

// Two SSR items: over 0 or 1 business there is no sort (MEH-4821), so the results counter (and thus the sort select) render.
// MEH-1864: the sort control is gated on the catalog having enough reviewed
// businesses; every case in THIS file describes the above-threshold behaviour,
// so the flag is on. The gated (below-threshold) behaviour lives in
// RatingDataGate.test.jsx.
const PROPS = {
  initialItems: [{ id: "1", categories: [] }, { id: "2", categories: [] }],
  initialTotal: 2,
  initialPage: 1,
  totalPages: 1,
  perPage: 24,
  ratingSortEnabled: true,
};

const sortCalls = () =>
  apiGet.mock.calls.filter(
    ([url, cfg]) => url === "/producers" && cfg?.params?.sort !== undefined,
  );

// MEH-2294: the infinite-scroll sentinel mounts an IntersectionObserver
// (jsdom has none). Capture the callback so a test can scroll "page 2" in.
let ioCallback = null;
beforeAll(() => {
  global.IntersectionObserver = class {
    constructor(cb) { ioCallback = cb; }
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  params = {};
  apiGet.mockClear();
  ioCallback = null;
  clearUserLocation();
  apiGet.mockImplementation(() => Promise.resolve({ data: [], headers: { "x-total-count": "1" } }));
});

// MEH-2616: picking "מרחק" without a fix shows a toast on failure.
const toastInfo = vi.fn();
const toastError = vi.fn();
vi.mock("@/lib/toast", () => ({
  showToast: { info: (...a) => toastInfo(...a), error: (...a) => toastError(...a) },
}));

// The vitest config reuses one jsdom environment across files, so a fix left
// in localStorage would leak into e.g. RatingDataGate.test.jsx's hidden-control case.
afterEach(() => clearUserLocation());

describe("ProducersClient sort select (MEH-1483)", () => {
  it("renders the sort select defaulting to the daily order — distance enabled even without a fix", () => {
    render(<ProducersClient {...PROPS} />);
    const select = screen.getByTestId("producers-sort");
    expect(select).toHaveValue("daily");
    // MEH-2294: daily · newest · rating · distance. MEH-2616: distance is a trigger,
    // never a grey option (the /map decision, MEH-2014).
    expect(select.querySelectorAll("option")).toHaveLength(4);
    expect(screen.getByTestId("producers-sort-distance")).not.toBeDisabled();
  });

  it.each([
    [1, 0],
    [2, 1],
  ])("%i businesses: %i sort beside the count", (n, sorts) => {
    render(<ProducersClient {...PROPS} initialItems={PROPS.initialItems.slice(0, n)} initialTotal={n} />);
    expect(screen.getAllByTestId("card")).toHaveLength(n);
    expect(screen.queryAllByTestId("producers-sort")).toHaveLength(sorts);
  });

  it("default (daily) mount never sends a sort param to /producers", () => {
    render(<ProducersClient {...PROPS} />);
    expect(sortCalls()).toHaveLength(0);
  });

  it("picking newest asks the API for it: the default is the daily order, not created_at", async () => {
    render(<ProducersClient {...PROPS} />);
    fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "newest" } });
    expect(window.location.search).toContain("sort=newest");
    await waitFor(() => expect(sortCalls().some(([, cfg]) => cfg.params.sort === "newest")).toBe(true));
  });

  it("page 1 drawn yesterday: today's order repeats some and skips one, and every business shows once", async () => {
    const rows = (from, to) => Array.from({ length: to - from }, (_, i) => ({ id: `d${from + i}`, name: `עסק ${from + i}`, categories: [] }));
    // Today: d30 moved up to page 1 and d3 down to page 2.
    const today = { 0: [...rows(0, 3), ...rows(30, 31), ...rows(4, 24)], 24: [...rows(3, 4), ...rows(24, 30)] };
    apiGet.mockImplementation((_, cfg) =>
      Promise.resolve({ data: today[cfg?.params?.offset ?? 0] ?? [], headers: { "x-total-count": "31" } }),
    );
    render(<ProducersClient {...PROPS} initialItems={rows(0, 24)} totalPages={2} initialTotal={31} />);
    const shown = () => screen.getAllByTestId("card").map((c) => c.dataset.id);
    for (const want of [30, 31]) {
      await waitFor(() => expect(ioCallback).not.toBeNull());
      act(() => ioCallback([{ isIntersecting: true }]));
      await waitFor(() => expect(shown()).toHaveLength(want));
    }
    expect(new Set(shown()).size).toBe(31);
  });

  it("picking rating syncs ?sort=rating to the URL and refetches with sort=rating", async () => {
    render(<ProducersClient {...PROPS} />);
    fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "rating" } });
    expect(window.location.search).toContain("sort=rating");
    await waitFor(() => {
      const calls = sortCalls();
      expect(calls.length).toBeGreaterThan(0);
      expect(calls.some(([, cfg]) => cfg.params.sort === "rating")).toBe(true);
    });
  });

  // MEH-4467 pin: the reset moved from an effect into render. Back to daily
  // still shows the server page again, with no fetch for it.
  it("rating then daily: the sorted page is replaced by the server page, no refetch", async () => {
    const ratingItems = [{ id: "r1", categories: [] }, { id: "r2", categories: [] }, { id: "r3", categories: [] }];
    apiGet.mockImplementation((url, cfg) =>
      Promise.resolve(
        cfg?.params?.sort === "rating"
          ? { data: ratingItems, headers: { "x-total-count": "3" } }
          : { data: [], headers: { "x-total-count": "1" } },
      ),
    );
    render(<ProducersClient {...PROPS} />);
    expect(screen.getAllByTestId("card")).toHaveLength(2);
    fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "rating" } });
    await waitFor(() => expect(screen.getAllByTestId("card")).toHaveLength(3));
    const callsBefore = apiGet.mock.calls.length;
    fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "daily" } });
    expect(screen.getAllByTestId("card")).toHaveLength(2);
    expect(apiGet.mock.calls.slice(callsBefore).filter(([url]) => url === "/producers")).toHaveLength(0);
  });

  it("hydrates from a ?sort=rating deep-link and fetches sorted page 1", async () => {
    params = { sort: "rating" };
    render(<ProducersClient {...PROPS} />);
    expect(screen.getByTestId("producers-sort")).toHaveValue("rating");
    await waitFor(() => {
      expect(
        sortCalls().some(
          ([, cfg]) => cfg.params.sort === "rating" && cfg.params.offset === 0,
        ),
      ).toBe(true);
    });
  });
});

// MEH-2294: the distance axis. Once a fix exists (useUserLocation) and it is
// chosen, it sends sort=distance + lat/lng on the sorted page 1,
// every infinite-scroll page and the filtered fetch — never a radius.
const LAT = 32.08;
const LNG = 34.78;
const distanceCalls = () =>
  apiGet.mock.calls.filter(([url, cfg]) => url === "/producers" && cfg?.params?.sort === "distance");

describe("ProducersClient distance sort (MEH-2294)", () => {
  it("picking distance syncs ?sort=distance and fetches with lat+lng and no radius", async () => {
    setUserLocation(LAT, LNG);
    render(<ProducersClient {...PROPS} />);
    fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "distance" } });
    expect(window.location.search).toContain("sort=distance");
    await waitFor(() => expect(distanceCalls().length).toBeGreaterThan(0));
    for (const [, cfg] of distanceCalls()) {
      expect(cfg.params).toMatchObject({ sort: "distance", lat: LAT, lng: LNG, offset: 0 });
      expect(cfg.params).not.toHaveProperty("radius_km");
    }
  });

  it("infinite-scroll pages carry the distance sort and origin", async () => {
    setUserLocation(LAT, LNG);
    // A full sorted page 1 → hasMore stays true → the sentinel mounts.
    apiGet.mockImplementation(() =>
      Promise.resolve({
        data: Array.from({ length: 24 }, (_, i) => ({ id: `d${i}`, categories: [] })),
        headers: { "x-total-count": "48" },
      }),
    );
    render(<ProducersClient {...PROPS} totalPages={2} initialTotal={48} />);
    fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "distance" } });
    await waitFor(() => expect(distanceCalls().length).toBeGreaterThan(0));
    await waitFor(() => expect(ioCallback).not.toBeNull());
    // A fast scroll on a slow phone delivers both entries in one call. Reading
    // the first one never loaded page 2 (MEH-4711).
    act(() => ioCallback([{ isIntersecting: false }, { isIntersecting: true }]));
    await waitFor(() => {
      expect(
        distanceCalls().some(
          ([, cfg]) => cfg.params.offset === 24 && cfg.params.lat === LAT && cfg.params.lng === LNG,
        ),
      ).toBe(true);
    });
  });

  it("a ?sort=distance deep-link with no fix sends no sort until a fix arrives", async () => {
    params = { sort: "distance" };
    // The sorted page 1 must carry two rows (one has no order, MEH-4821): an empty page with a non-zero total
    // renders the page-overflow state, which has no sort control to read.
    apiGet.mockImplementation(() =>
      Promise.resolve({ data: [{ id: "d1", categories: [] }, { id: "d2", categories: [] }], headers: { "x-total-count": "2" } }),
    );
    render(<ProducersClient {...PROPS} />);
    // No origin → effective order is the default, and the backend is never
    // asked for a distance sort it would 422.
    expect(screen.getByTestId("producers-sort")).toHaveValue("daily");
    expect(sortCalls()).toHaveLength(0);
    act(() => setUserLocation(LAT, LNG));
    await waitFor(() => expect(distanceCalls().length).toBeGreaterThan(0));
    expect(screen.getByTestId("producers-sort")).toHaveValue("distance");
  });

  it("below the rating threshold the control stays: daily + newest + distance, with or without a fix", () => {
    const { unmount } = render(<ProducersClient {...PROPS} ratingSortEnabled={false} />);
    const opts = () => [...screen.getByTestId("producers-sort").querySelectorAll("option")].map((o) => o.value);
    expect(opts()).toEqual(["daily", "newest", "distance"]);
    unmount();
    setUserLocation(LAT, LNG);
    render(<ProducersClient {...PROPS} ratingSortEnabled={false} />);
    expect(opts()).toEqual(["daily", "newest", "distance"]);
    // Default stays byte-identical: no sort param on mount even with a fix.
    expect(sortCalls()).toHaveLength(0);
  });
});

// MEH-2616: "מרחק" without a fix asks the browser for one, in context.
describe("ProducersClient distance as a location trigger (MEH-2616)", () => {
  let getCurrentPosition;
  beforeEach(() => {
    toastInfo.mockClear();
    toastError.mockClear();
    getCurrentPosition = vi.fn();
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });
  });
  afterEach(() => {
    delete navigator.geolocation;
  });

  it("never asks for a location on mount", () => {
    render(<ProducersClient {...PROPS} />);
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  it("granted: stores the fix and sorts by distance from it", async () => {
    getCurrentPosition.mockImplementation((ok) =>
      ok({ coords: { latitude: LAT, longitude: LNG } }),
    );
    // Two rows on the sorted page 1 (one has no order, MEH-4821): an empty page with a non-zero total renders
    // the page-overflow state, which has no sort control to read.
    apiGet.mockImplementation(() =>
      Promise.resolve({ data: [{ id: "d1", categories: [] }, { id: "d2", categories: [] }], headers: { "x-total-count": "2" } }),
    );
    render(<ProducersClient {...PROPS} />);
    fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "distance" } });
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(distanceCalls().length).toBeGreaterThan(0));
    expect(distanceCalls()[0][1].params).toMatchObject({ sort: "distance", lat: LAT, lng: LNG });
    expect(screen.getByTestId("producers-sort")).toHaveValue("distance");
    expect(window.location.search).toContain("sort=distance");
  });

  it("denied: a toast says why and the order stays as it was", async () => {
    getCurrentPosition.mockImplementation((_ok, fail) => fail({ code: 1 }));
    render(<ProducersClient {...PROPS} />);
    fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "distance" } });
    await waitFor(() => expect(toastInfo).toHaveBeenCalledWith("map.client.errors.permission_denied"));
    expect(screen.getByTestId("producers-sort")).toHaveValue("daily");
    expect(sortCalls()).toHaveLength(0);
  });

  it.each([
    [2, "map.client.errors.position_unavailable"],
    [3, "map.client.errors.timeout"],
    [99, "map.client.errors.gps_unknown"],
  ])("error code %i: toast %s, order unchanged", async (code, key) => {
    getCurrentPosition.mockImplementation((_ok, fail) => fail({ code }));
    render(<ProducersClient {...PROPS} />);
    fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "distance" } });
    await waitFor(() => expect(toastInfo).toHaveBeenCalledWith(key));
    expect(screen.getByTestId("producers-sort")).toHaveValue("daily");
  });

  it("no geolocation API: error toast, no request", () => {
    delete navigator.geolocation;
    render(<ProducersClient {...PROPS} />);
    fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "distance" } });
    expect(toastError).toHaveBeenCalledWith("map.client.errors.no_gps");
    expect(sortCalls()).toHaveLength(0);
  });

  it("an answer after unmount is dropped (no stored fix)", async () => {
    let answer;
    getCurrentPosition.mockImplementation((ok) => { answer = ok; });
    const { unmount } = render(<ProducersClient {...PROPS} />);
    fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "distance" } });
    unmount();
    answer({ coords: { latitude: LAT, longitude: LNG } });
    await Promise.resolve(); // the answer settles a promise; let it run
    expect(localStorage.getItem("user_location")).toBeNull();
  });

  it("a late answer keeps a search submitted while it was pending", async () => {
    let answer;
    getCurrentPosition.mockImplementation((ok) => { answer = ok; });
    apiGet.mockImplementation(() =>
      Promise.resolve({ data: [{ id: "d1", categories: [] }, { id: "d2", categories: [] }], headers: { "x-total-count": "2" } }),
    );
    render(<ProducersClient {...PROPS} />);
    fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "distance" } });
    const box = screen.getByRole("searchbox");
    fireEvent.change(box, { target: { value: "לחם" } });
    fireEvent.submit(box.closest("form"));
    await act(async () => answer({ coords: { latitude: LAT, longitude: LNG } }));
    // The callback must sync the URL from the CURRENT filters: a closure
    // captured at pick time would rewrite it without q=.
    expect(window.location.search).toContain("sort=distance");
    expect(window.location.search).toContain(`q=${encodeURIComponent("לחם")}`);
  });

  it("pending: the select is disabled while the browser answers", () => {
    render(<ProducersClient {...PROPS} />); // getCurrentPosition never calls back
    fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "distance" } });
    expect(screen.getByTestId("producers-sort")).toBeDisabled();
  });

  it("prompt dismissed with no callback: the select is released after 15 s", () => {
    vi.useFakeTimers();
    try {
      render(<ProducersClient {...PROPS} />); // getCurrentPosition never calls back
      fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "distance" } });
      expect(screen.getByTestId("producers-sort")).toBeDisabled();
      act(() => vi.advanceTimersByTime(15000));
      expect(screen.getByTestId("producers-sort")).not.toBeDisabled();
      expect(screen.getByTestId("producers-sort")).toHaveValue("daily");
    } finally {
      vi.useRealTimers();
    }
  });

  it("with a stored fix: sorts at once, no browser prompt", async () => {
    setUserLocation(LAT, LNG);
    render(<ProducersClient {...PROPS} />);
    fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "distance" } });
    expect(getCurrentPosition).not.toHaveBeenCalled();
    await waitFor(() => expect(distanceCalls().length).toBeGreaterThan(0));
  });
});

// MEH-2233: one of the first cards' photos is the /producers LCP element.
// The first four (one row at xl, two on a phone) load eagerly; only the first
// two (the phone's first row) get fetchpriority=high.
describe("ProducersClient first-screen card photos (MEH-2233)", () => {
  it("first two high, next two eager, the rest lazy", () => {
    const items = Array.from({ length: 6 }, (_, i) => ({ id: String(i + 1), categories: [] }));
    render(<ProducersClient {...PROPS} initialItems={items} initialTotal={6} />);
    const flags = screen.getAllByTestId("card").map((c) => c.getAttribute("data-priority"));
    expect(flags).toEqual(["high", "high", "eager", "eager", "lazy", "lazy"]);
  });
});
