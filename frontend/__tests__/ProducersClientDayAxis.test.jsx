import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ProducersClient from "@/components/ProducersClient";

// MEH-1825: the delivery-day axis on /producers — the surface MEH-1774 declared
// canonical. Before this ticket the day axis was mounted only by the home
// grid, so tapping "משלוח" on home deep-linked to the one page where the day
// filter did not exist. These cases pin the four behaviours the ticket's
// acceptance criteria name, all of which are about the CITY PRECONDITION:
// delivery_day is meaningless without delivery_city (MEH-1645 same-row EXISTS),
// so it must never be hydrated, written to the URL, or sent to the API alone.
//

const router = { replace: vi.fn(), push: vi.fn() };
let params = {};

const { apiGet } = vi.hoisted(() => ({
  apiGet: vi.fn(() => Promise.resolve({ data: [], headers: { "x-total-count": "0" } })),
}));

// MEH-819: ProducersClient now mounts EnSearchNotice, which pulls LanguageToggle
// -> @/i18n/navigation -> next-intl's createNavigation, which imports
// next/navigation for real and fails under the partial mocks in this file.
// Stubbed here; the notice's own contract lives in EnSearchNotice.test.jsx and
// its mount on /producers is pinned in ProducersClientSearch.test.jsx.
// MEH-2767: the chip gate counts the unfiltered snapshot hook; see the helper.
vi.mock("@/lib/use-catalog-snapshot", async () =>
  (await import("./helpers/catalog-snapshot")).catalogSnapshotMock);
vi.mock("@/components/EnSearchNotice", () => ({ default: () => null }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => ({
    // MEH-2036: a repeated key is expressed as an ARRAY value in `params`.
    // get() returns the first member (URLSearchParams semantics); getAll()
    // returns the whole list, flattened — NOT a nested array.
    get: (k) => (k in params ? (Array.isArray(params[k]) ? params[k][0] ?? null : params[k]) : null),
    getAll: (k) => (k in params ? [params[k]].flat() : []),
  }),
}));
vi.mock("next-intl", () => ({ useLocale: () => "he", useTranslations: (s) => (k) => (s ? `${s}.${k}` : k) }));
vi.mock("next/link", () => ({ default: ({ children, href }) => <a href={href}>{children}</a> }));
// Enumerated, not a Proxy: a Proxy's getter runs during ProducersClient's
// import and dereferences the JSX runtime before vitest has initialised it.
vi.mock("@phosphor-icons/react", () => ({
  ArrowsDownUp: () => null, // MEH-4821: «מיון» (ui/SortSelect.jsx)
  Bell: () => null, // MEH-4821: "tell me when" (RestockControl.jsx)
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
  // Glyphs of the filter row (MEH-2186). Same hand-enumeration rule as the
  // comment above — a missing export kills the whole file at import time.
  CaretUp: (p) => <span {...p} />,
  CalendarBlank: (p) => <span {...p} />,
  X: (p) => <span {...p} />,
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
    Meat: Glyph,
    FishSimple: Glyph,
    Cheese: Glyph,
    Bread: Glyph,
    OliveOil: Glyph,
    Hive: Glyph,
  };
});
vi.mock("@/components/Breadcrumb", () => ({ default: () => null }));
vi.mock("@/components/ProducerCard", () => ({ default: () => <div data-testid="card" /> }));
vi.mock("@/components/ChipScrollRow", () => ({
  default: ({ chips = [], onChipClick }) => (
    <div data-testid="chip-row">
      {/* MEH-4360: only in the row that holds the city chip, not the quiz chip's row. */}
      {chips.some((c) => c.key === "city") && <button data-testid="chip-city" onClick={() => onChipClick("city")}>city</button>}
      {chips.map((c) => (
        <button key={c.key} onClick={() => onChipClick(c.key)}>{c.label}</button>
      ))}
    </div>
  ),
}));
vi.mock("@/components/LocationModal", () => ({
  default: ({ open }) => (open ? <div data-testid="location-modal" /> : null),
}));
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
vi.mock("@/lib/recently-viewed", () => ({ getRecentlyViewedIds: () => [] }));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/api", () => ({ default: { get: apiGet } }));

const PROPS = { initialItems: [], initialTotal: 0, initialPage: 1, totalPages: 1, perPage: 12 };

/** Params of every GET /producers call, flattened. */
const listingCalls = () =>
  apiGet.mock.calls.filter(([url]) => url === "/producers").map(([, cfg]) => cfg?.params ?? {});

const urlParam = (k) => new URLSearchParams(window.location.search).get(k);
/** MEH-2036: the day axis serializes as REPEATED ?delivery_days= keys. */
const urlParams = (k) => new URLSearchParams(window.location.search).getAll(k);

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  params = {};
  apiGet.mockClear();
});

// MEH-4074: the weekday picker is gone («מתי?» asks for a date). The weekdays
// are read only from links shared before it, shown as one tag, and removable.
const DAYS_TAG = "producers-active-days";
describe("ProducersClient weekdays from an old link (MEH-1825)", () => {
  it.each([
    ["the legacy singular", { delivery_day: "שלישי" }, ["שלישי"]],
    ["one day", { delivery_days: ["שישי"] }, ["שישי"]],
    ["many, without invalid and duplicate members", { delivery_days: ["רביעי", "רביעי", "nope", "שישי"] }, ["רביעי", "שישי"]],
    ["the plural wins over the singular", { delivery_day: "שלישי", delivery_days: ["שישי"] }, ["שישי"]],
  ])("%s: filters on load and shows one tag", (_name, link, days) => {
    params = { city: "חיפה", ...link };
    render(<ProducersClient {...PROPS} />);
    expect(listingCalls()[0]).toMatchObject({ delivery_city: "חיפה", delivery_days: days });
    expect(screen.getByTestId(DAYS_TAG)).toHaveTextContent(days.join(" · "));
    expect(screen.queryByTestId("delivery-day-chip")).toBeNull();
  });

  it("days WITHOUT a city are ignored: no tag, no request", () => {
    params = { delivery_day: "שלישי" };
    render(<ProducersClient {...PROPS} />);
    expect(screen.queryByTestId(DAYS_TAG)).toBeNull();
    expect(listingCalls()).toHaveLength(0);
  });

  it("an invalid ?delivery_day= value is dropped client-side, never sent", () => {
    params = { city: "חיפה", delivery_day: "יום-שאינו-קיים" };
    render(<ProducersClient {...PROPS} />);
    expect(listingCalls()[0]).toMatchObject({ delivery_city: "חיפה" });
    expect(listingCalls()[0]).not.toHaveProperty("delivery_days");
    expect(screen.queryByTestId(DAYS_TAG)).toBeNull();
  });

  it("the tag's ✕ clears the whole day set and KEEPS the city", () => {
    params = { city: "חיפה", delivery_days: ["רביעי", "שישי"] };
    render(<ProducersClient {...PROPS} />);
    apiGet.mockClear();
    fireEvent.click(screen.getByTestId(DAYS_TAG));
    expect(urlParams("delivery_days")).toEqual([]);
    expect(urlParam("city")).toBe("חיפה");
    expect(listingCalls()[0]).toMatchObject({ delivery_city: "חיפה" });
    expect(listingCalls()[0]).not.toHaveProperty("delivery_days");
    expect(screen.queryByTestId(DAYS_TAG)).toBeNull();
  });

  it("clearing the city drops the days with it", () => {
    params = { city: "חיפה", delivery_day: "שלישי" };
    render(<ProducersClient {...PROPS} />);
    fireEvent.click(screen.getByTestId("chip-city"));
    expect(urlParam("city")).toBeNull();
    expect(urlParams("delivery_days")).toEqual([]);
    expect(screen.queryByTestId(DAYS_TAG)).toBeNull();
  });
});

// MEH-4360 (Sapir 7/12): «התאמה אישית» shows only from 100 published businesses;
// the count is the server's initialTotal, so it is in the first frame. MEH-4821
// (31/12): a line of its own among the cards, and none before the first rows.
const rows = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `בית עסק ${i}`, category_id: 1, images: [] }));
describe("ProducersClient personal match gate", () => {
  it.each([
    [0, 0, 0],
    [99, 6, 0],
    [100, 1, 0],
    [100, 4, 1],
    // Two places in the HTML; the page's width shows one of them.
    [100, 6, 2],
  ])("initialTotal %i with %i cards -> offers in the HTML: %i", (total, cards, offers) => {
    localStorage.clear();
    render(<ProducersClient {...PROPS} initialItems={rows(cards)} initialTotal={total} />);
    expect(screen.queryAllByTestId("personal-match-offer")).toHaveLength(offers);
    expect(screen.queryByTestId("personal-match-chip")).toBeNull();
  });

  // Saved answers from an earlier visit: below the gate they never reach the
  // listing (no match read, so no re-order and no label); at the gate they do.
  it.each([
    [99, false],
    [100, true],
  ])("saved answers, initialTotal %i -> match read: %s", async (total, read) => {
    localStorage.setItem("personal_match_v1", JSON.stringify({ diet: "vegan", allergens: [], city: "", receive: "both" }));
    render(<ProducersClient {...PROPS} initialTotal={total} />);
    const matchRead = () => listingCalls().some((p) => p.vegan === true && p.limit === 100);
    if (read) await waitFor(() => expect(matchRead()).toBe(true));
    else {
      await new Promise((r) => setTimeout(r, 50));
      expect(matchRead()).toBe(false);
    }
    localStorage.clear();
  });
});
