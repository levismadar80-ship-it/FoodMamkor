import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import ProducersClient from "@/components/ProducersClient";
import { clearUserLocation } from "@/lib/user-location";

// A failed GET /producers is an error with a retry, never «לא מצאנו» or «that is
// everything». Three requests can fail: the filtered list, the sorted first
// page, and the next page of the endless scroll.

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
vi.mock("next-intl", () => ({ useTranslations: (s) => (k) => (s ? `${s}.${k}` : k) }));
vi.mock("next/link", () => ({ default: ({ children, href }) => <a href={href}>{children}</a> }));
vi.mock("@phosphor-icons/react", () => ({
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
  // MEH-2186: DeliveryDayRow became a dropdown chip and now imports these.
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
vi.mock("@/components/CategoryIcons", () => {
  const Glyph = (p) => <span {...p} />;
  return {
    CATEGORY_GLYPHS: {},
    Meat: Glyph, FishSimple: Glyph, Cheese: Glyph, Bread: Glyph, OliveOil: Glyph, Hive: Glyph,
  };
});
vi.mock("@/components/Breadcrumb", () => ({ default: () => null }));
// MEH-2233: forwards imagePriority so the first-screen set is observable.
vi.mock("@/components/ProducerCard", () => ({
  default: ({ imagePriority }) => <div data-testid="card" data-priority={imagePriority ?? "lazy"} />,
}));
vi.mock("@/components/ChipScrollRow", () => ({ default: () => null }));
vi.mock("@/components/LocationModal", () => ({ default: () => null }));
vi.mock("@/components/Skeleton", () => ({ SkeletonProducerGrid: () => <div data-testid="skeleton" /> }));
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

vi.mock("@/lib/toast", () => ({ showToast: { info: vi.fn(), error: vi.fn() } }));

const rows = (n, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `p${from + i}`, categories: [] }));
const page = (data, total = data.length) => Promise.resolve({ data, headers: { "x-total-count": String(total) } });
const tooMany = () => Promise.reject(Object.assign(new Error("429"), { response: { status: 429 } }));

/** What GET /producers answers next; every other route answers with nothing. */
let answer;
let ioCallback;
let watched; // the element the live observer watches
beforeAll(() => {
  global.IntersectionObserver = class {
    constructor(cb) { this.cb = cb; }
    observe(el) { ioCallback = this.cb; watched = el; }
    unobserve() {}
    disconnect() { if (ioCallback === this.cb) ioCallback = null; }
  };
});
beforeEach(() => {
  window.history.replaceState(null, "", "/producers");
  params = {};
  ioCallback = null;
  clearUserLocation();
  answer = () => page([]);
  apiGet.mockReset();
  apiGet.mockImplementation((url, cfg) => (url === "/producers" && cfg?.params ? answer() : page([])));
});

const PROPS = { initialItems: rows(24), initialTotal: 48, initialPage: 1, totalPages: 2, perPage: 24, ratingSortEnabled: true };
const EMPTY_STATES = ["producers-filter-empty", "producers-catalog-empty"];
const expectNoEmptyState = () => EMPTY_STATES.forEach((id) => expect(screen.queryByTestId(id)).toBeNull());
const cards = () => screen.queryAllByTestId("card").length;
const listCalls = () => apiGet.mock.calls.filter(([url, cfg]) => url === "/producers" && cfg?.params).length;

describe("ProducersClient: a failed list request", () => {
  it("filtered list: error and retry, not «no results»; the retry loads the list", async () => {
    params = { q: "דבש" };
    answer = tooMany;
    render(<ProducersClient {...PROPS} />);
    const alert = await screen.findByTestId("producers-load-error");
    expect(alert).toHaveTextContent("map.errors.load_failed");
    expectNoEmptyState();
    expect(cards()).toBe(0);
    expect(screen.queryByTestId("skeleton")).toBeNull();

    answer = () => page(rows(2));
    fireEvent.click(screen.getByTestId("producers-load-error-retry"));
    expect(screen.queryByTestId("producers-load-error")).toBeNull();
    expect(screen.getByTestId("skeleton")).toBeInTheDocument();
    expect(await screen.findAllByTestId("card")).toHaveLength(2);
  });

  it("filtered list: a retry that fails again shows the error again", async () => {
    params = { q: "דבש" };
    answer = tooMany;
    render(<ProducersClient {...PROPS} />);
    fireEvent.click(await screen.findByTestId("producers-load-error-retry"));
    expect(await screen.findByTestId("producers-load-error")).toBeInTheDocument();
    expect(listCalls()).toBe(2);
  });

  it("filtered list: a real empty answer still says «no results»", async () => {
    params = { q: "דבש" };
    render(<ProducersClient {...PROPS} />);
    expect(await screen.findByTestId("producers-filter-empty")).toBeInTheDocument();
    expect(screen.queryByTestId("producers-load-error")).toBeNull();
  });

  it("sorted first page: error and retry, not «this page does not exist»", async () => {
    answer = tooMany;
    render(<ProducersClient {...PROPS} />);
    fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "rating" } });
    expect(await screen.findByTestId("producers-load-error")).toBeInTheDocument();
    expect(cards()).toBe(0);

    answer = () => page(rows(3), 3);
    fireEvent.click(screen.getByTestId("producers-load-error-retry"));
    expect(screen.getByTestId("skeleton")).toBeInTheDocument();
    expect(await screen.findAllByTestId("card")).toHaveLength(3);
  });

  it("sorted first page: back to the default order shows the server's list, no error", async () => {
    answer = tooMany;
    render(<ProducersClient {...PROPS} />);
    fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "rating" } });
    await screen.findByTestId("producers-load-error");
    fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "newest" } });
    expect(screen.queryByTestId("producers-load-error")).toBeNull();
    expect(cards()).toBe(24);
  });

  it("next page: the loaded cards stay, with an error and a retry under them", async () => {
    answer = tooMany;
    render(<ProducersClient {...PROPS} />);
    await act(async () => ioCallback([{ isIntersecting: true }]));
    expect(screen.getByTestId("producers-more-error")).toBeInTheDocument();
    expect(cards()).toBe(24);
    expect(screen.queryByText("producers.discovery.all_shown")).toBeNull();
    // Nothing watches the scroll any more: a 429 must not feed itself.
    expect(ioCallback).toBeNull();
    expect(listCalls()).toBe(1);

    answer = () => page(rows(24, 24), 48);
    await act(async () => fireEvent.click(screen.getByTestId("producers-more-error-retry")));
    expect(cards()).toBe(48);
    expect(screen.queryByTestId("producers-more-error")).toBeNull();
    expect(apiGet.mock.calls.filter(([url, cfg]) => url === "/producers" && cfg?.params).at(-1)[1].params.offset).toBe(24);
  });

  // The error unmounts the list, so the list that returns has a new sentinel.
  it.each([
    ["the retry", () => fireEvent.click(screen.getByTestId("producers-load-error-retry"))],
    ["the default order", () => fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "newest" } })],
  ])("after a failed sort, %s brings back a list that keeps loading", async (_name, recover) => {
    answer = tooMany;
    render(<ProducersClient {...PROPS} />);
    fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "rating" } });
    await screen.findByTestId("producers-load-error");
    answer = () => page(rows(24), 48);
    recover();
    expect(await screen.findAllByTestId("card")).toHaveLength(24);
    expect(watched.isConnected).toBe(true);
    answer = () => page(rows(24, 24), 48);
    await act(async () => ioCallback([{ isIntersecting: true }]));
    expect(cards()).toBe(48);
  });

  it("a next page asked in the old order changes nothing after a sort change", async () => {
    let failLate;
    answer = () => new Promise((_resolve, reject) => { failLate = reject; });
    render(<ProducersClient {...PROPS} />);
    await act(async () => ioCallback([{ isIntersecting: true }]));
    answer = () => page(rows(24), 48);
    fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "rating" } });
    await act(async () => failLate(new Error("network")));
    expect(screen.queryByTestId("producers-more-error")).toBeNull();
    expect(cards()).toBe(24);
  });

  it("after a failed next page, a new order loads its first page before its next one", async () => {
    answer = tooMany;
    render(<ProducersClient {...PROPS} />);
    await act(async () => ioCallback([{ isIntersecting: true }]));
    await screen.findByTestId("producers-more-error");
    let firstPage;
    answer = () => new Promise((resolve) => { firstPage = resolve; });
    watched = null;
    fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "rating" } });
    expect(watched).toBeNull();
    await act(async () => firstPage(await page(rows(24), 48)));
    expect(watched).not.toBeNull();
  });

  it("a next page asked before leaving an order and coming back to it is ignored", async () => {
    let late;
    answer = () => new Promise((resolve) => { late = resolve; });
    render(<ProducersClient {...PROPS} />);
    await act(async () => ioCallback([{ isIntersecting: true }]));
    const answerLate = late;
    answer = () => page(rows(24), 48);
    fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "rating" } });
    await act(async () => {});
    fireEvent.change(screen.getByTestId("producers-sort"), { target: { value: "newest" } });
    await act(async () => answerLate(await page(rows(24, 72), 96)));
    expect(cards()).toBe(24);
  });
});
