import { describe, it, expect, vi, beforeEach } from "vitest";
import { pickDate, dateValue } from "./helpers/pick-date";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { withTopBar } from "./helpers/top-bar";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import api from "@/lib/api";
import ProducersClient from "@/components/ProducersClient";

const show = withTopBar("/producers");

// MEH-1503: the "בעיר שלי" chip on /producers must consume the saved user city
// (localStorage user_city — seeded from the profile on login by MEH-1485)
// instead of always opening LocationModal:
//   - saved city present  → apply it as ?city= immediately, NO modal, and run
//     the same apply path as a modal pick (setUserCity → MEH-1485 write-back).
//   - no saved city       → LocationModal opens (current behavior preserved).
//   - cityFilter active   → click clears it (toggle behavior preserved).

const router = { replace: vi.fn(), push: vi.fn() };
let params = {}; // drives useSearchParams().get / getAll

// Controllable saved-city value for useUserCity().city.
let savedCity = null;
const setCityMock = vi.fn();

// MEH-819: ProducersClient now mounts EnSearchNotice, which pulls LanguageToggle
// -> @/i18n/navigation -> next-intl's createNavigation, which imports
// next/navigation for real and fails under the partial mocks in this file.
// Stubbed here; the notice's own contract lives in EnSearchNotice.test.jsx and
// its mount on /producers is pinned in ProducersClientSearch.test.jsx.
vi.mock("@/components/EnSearchNotice", () => ({ default: () => null }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => ({
    get: (k) => (k in params ? params[k] : null),
    getAll: (k) => (k in params ? [params[k]] : []),
  }),
}));
vi.mock("next-intl", () => ({ useLocale: () => "he", useTranslations: (s) => (k) => (s ? `${s}.${k}` : k) }));
vi.mock("next/link", () => ({ default: ({ children, href }) => <a href={href}>{children}</a> }));
vi.mock("@phosphor-icons/react", () => ({
  ArrowsDownUp: () => null, // MEH-4821: «מיון» (ui/SortSelect.jsx)
  Bell: () => null, // MEH-4821: "tell me when" (RestockControl.jsx)
  Check: () => null,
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

// Stub the icon module so the real Phosphor glyphs it maps (category-registry
// pulls CATEGORY_ICONS from here) don't need to be enumerated in the partial
// phosphor mock above. City-chip wiring never renders category glyphs.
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
// Interactive stand-in: always exposes a "city" chip button so the test can
// trigger handleChipClick("city") without depending on chip-row internals.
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
// Render a marker only when open, so we can assert the modal did / didn't open.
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
  readUserCity: () => savedCity,
  useUserCity: () => ({ setCity: setCityMock, clearCity: vi.fn() }),
  useUserCityInRender: () => savedCity,
}));
// MEH-4074: «למתי?» reads the Israel day; fixed so «היום» / «מחר» are known.
// `serverDay` is the day the HTML was drawn on, read while hydrating as the real hook does.
let serverDay = "2026-12-01";
vi.mock("@/lib/use-israel-today", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    default: function useIsraelToday() {
      return useSyncExternalStore(() => () => {}, () => "2026-12-01", () => serverDay);
    },
  };
});
vi.mock("@/lib/israel-date", () => ({ israelToday: () => "2026-12-01" }));
vi.mock("@/lib/recently-viewed", () => ({ getRecentlyViewedIds: () => [] }));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: [], headers: { "x-total-count": "0" } })) },
}));

const PROPS = { initialItems: [], initialTotal: 0, initialPage: 1, totalPages: 1, perPage: 12 };

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  params = {};
  savedCity = null;
  setCityMock.mockClear();
});

describe("the city in the header's bar on /producers (MEH-1503)", () => {
  // Sapir 28/12: the button says «בחרו עיר», so a tap opens the window, where
  // the city of the last visit waits first. It no longer applies it unasked.
  it("saved city present → a tap opens the window and filters nothing by itself", async () => {
    savedCity = "תל אביב-יפו";
    show(<ProducersClient {...PROPS} />);
    fireEvent.click(screen.getByTestId("header-bar-location"));

    expect(await screen.findByTestId("location-modal")).toBeInTheDocument();
    expect(window.location.search).not.toContain("city=");
    expect(setCityMock).not.toHaveBeenCalled();
  });

  it("no saved city → opens LocationModal (current behavior preserved)", async () => {
    savedCity = null;
    show(<ProducersClient {...PROPS} />);
    fireEvent.click(screen.getByTestId("header-bar-location"));

    expect(await screen.findByTestId("location-modal")).toBeInTheDocument();
    expect(window.location.search).not.toContain("city=");
    expect(setCityMock).not.toHaveBeenCalled();
  });

  it("active city filter → a tap opens the dialog, to change or clear it", async () => {
    params = { city: "חיפה" };
    savedCity = "תל אביב-יפו"; // a saved city must not replace the chosen one
    show(<ProducersClient {...PROPS} />);
    expect(screen.getByTestId("header-bar-location")).toHaveTextContent("חיפה");
    fireEvent.click(screen.getByTestId("header-bar-location"));
    expect(await screen.findByTestId("location-modal")).toBeInTheDocument();
    expect(setCityMock).not.toHaveBeenCalled();
  });
});

// MEH-4074: «מתי?» leads the «סינון» panel; its date rides ?available_on= to the
// URL and the API, and shows as one tag. Cells: no date / «היום» / «מחר» / «תאריך אחר»
// (field) / a date from a shared link / cleared / a link with a past date.
describe("ProducersClient «מתי?» (MEH-4074)", () => {
  const pick = (name) =>
    fireEvent.click(within(screen.getByTestId("order-date-row")).getByText(name === "today" ? "opening_hours.today" : `producers.order_date.${name}`));
  const sentDates = () => api.get.mock.calls.map(([, c]) => c?.params?.available_on);
  const openPanel = () => fireEvent.click(screen.getByTestId("header-filters-button"));
  // Awaited: the panel holds its choices until their numbers come.
  const showPanel = async () => {
    show(<ProducersClient {...PROPS} />);
    openPanel();
    await screen.findByTestId("filter-sheet-body");
    await waitFor(() => expect(screen.queryByTestId("filter-sheet-choices-pending")).toBeNull());
  };
  const TAG = "producers-active-when";
  beforeEach(() => {
    api.get.mockClear();
    api.get.mockImplementation(() => Promise.resolve({ data: [], headers: { "x-total-count": "0" } }));
  });

  it("no date: three choices in the panel, no tag, nothing sent", async () => {
    await showPanel();
    expect(within(screen.getByTestId("order-date-row")).getAllByRole("switch")).toHaveLength(3);
    expect(screen.queryByTestId(TAG)).toBeNull();
    expect(screen.queryByTestId("order-date-field")).toBeNull();
    expect(sentDates().filter(Boolean)).toEqual([]);
  });

  it("«היום» and «מחר» send that date, put it in the URL and show one tag", async () => {
    await showPanel();
    pick("today");
    expect(sentDates()).toContain("2026-12-01");
    pick("tomorrow");
    expect(sentDates()).toContain("2026-12-02");
    expect(new URLSearchParams(window.location.search).get("available_on")).toBe("2026-12-02");
    expect(screen.getAllByTestId(TAG)).toHaveLength(1);
  });

  it("a tap on the chosen day clears it, and another day replaces it", async () => {
    await showPanel();
    const on = () => within(screen.getByTestId("order-date-row")).getAllByRole("switch").filter((el) => el.getAttribute("aria-checked") === "true").length;
    pick("today");
    pick("tomorrow");
    expect(on()).toBe(1);
    pick("tomorrow");
    expect(on()).toBe(0);
    expect(new URLSearchParams(window.location.search).get("available_on")).toBeNull();
  });

  it("«תאריך אחר» opens a date field bounded to 60 days (today + 59), and its date is sent", async () => {
    await showPanel();
    pick("other");
    const field = screen.getByTestId("order-date-field");
    // At 390 the row scrolls sideways: her tap moves focus (and the view) to the field.
    expect(document.activeElement).toBe(field);
    pickDate(field, "2026-12-24");
    // The calendar keeps her inside today … today + 59.
    fireEvent.click(field);
    const dialog = screen.getAllByRole("dialog").at(-1); // the calendar, over the panel
    expect(within(dialog).getByRole("button", { name: /, 1 בדצמבר 2026$/ })).not.toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "עבור לחודש הקודם" })).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(within(dialog).getByRole("button", { name: "עבור לחודש הבא" }));
    expect(within(dialog).getByRole("button", { name: /, 29 בינואר 2027$/ })).not.toBeDisabled();
    expect(within(dialog).getByRole("button", { name: /, 30 בינואר 2027$/ })).toBeDisabled();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(sentDates()).toContain("2026-12-24");
  });

  it("a shared link's date is read, fetched on load, and its tag clears it, field included", async () => {
    params = { order_date: "2026-12-24" };
    // The list stays loading, as it was when this case asserted at once: an
    // empty answer turns the tags into the empty state's own words.
    api.get.mockImplementation((_path, c) =>
      c?.params?.facets ? Promise.resolve({ data: [], headers: {} }) : new Promise(() => {}));
    await showPanel();
    expect(dateValue(screen.getByTestId("order-date-field"))).toBe("2026-12-24");
    expect(sentDates()).toContain("2026-12-24");
    fireEvent.click(screen.getByTestId(TAG));
    expect(window.location.search).not.toMatch(/order_date|available_on/);
    expect(screen.queryByTestId("order-date-field")).toBeNull();
    expect(screen.queryByTestId(TAG)).toBeNull();
  });

  // MEH-4100: /producers is served from a cache, so its HTML can be drawn on one
  // day and hydrated on the next. The link's date is judged by the visitor's day.
  const hydrateCachedYesterday = async (orderDate) => {
    params = { order_date: orderDate };
    serverDay = "2026-11-30";
    window.history.replaceState(null, "", `/producers?order_date=${orderDate}`);
    const host = document.createElement("div");
    host.innerHTML = renderToString(<ProducersClient {...PROPS} />);
    document.body.appendChild(host);
    const mismatches = [];
    let root;
    await act(async () => { root = hydrateRoot(host, <ProducersClient {...PROPS} />, { onRecoverableError: (e) => mismatches.push(e) }); });
    expect(mismatches).toEqual([]);
    return () => { act(() => root.unmount()); host.remove(); serverDay = "2026-12-01"; };
  };

  it("a page cached yesterday: a link to a day that has passed since does not filter", async () => {
    const cleanup = await hydrateCachedYesterday("2026-11-30");
    expect(new URLSearchParams(window.location.search).get("order_date")).toBeNull();
    expect(screen.queryByTestId("producers-empty-filter-date")).toBeNull();
    cleanup();
  });

  it("a page cached yesterday: the last day open today is read from the link, not dropped", async () => {
    const cleanup = await hydrateCachedYesterday("2027-01-29");
    expect(sentDates()).toContain("2027-01-29");
    expect(screen.getByTestId("producers-empty-filter-date")).toBeInTheDocument(); // the empty list names the date
    cleanup();
  });

  it("«תאריך אחר» after «היום» opens the field, keeps it on today's date, and a typed date out of range is not sent", async () => {
    await showPanel();
    pick("today");
    pick("other");
    const field = screen.getByTestId("order-date-field");
    expect(field).toHaveValue("2026-12-01");
    fireEvent.change(field, { target: { value: "2027-03-01" } });
    expect(sentDates()).not.toContain("2027-03-01");
    expect(screen.getByTestId("order-date-field")).toBeInTheDocument();
  });

  it("Back to a link without a date closes an open, empty «תאריך אחר»", async () => {
    window.history.pushState({}, "", "/producers");
    await showPanel();
    pick("other");
    expect(screen.getByTestId("order-date-field")).toBeInTheDocument();
    act(() => window.dispatchEvent(new PopStateEvent("popstate")));
    expect(screen.queryByTestId("order-date-field")).toBeNull();
  });

  it("a link with a city, days and a date sends the date and not the hidden days", () => {
    params = { city: "חיפה", delivery_days: "ראשון", order_date: "2026-12-24" };
    show(<ProducersClient {...PROPS} />);
    const calls = api.get.mock.calls.map(([, c]) => c?.params || {});
    expect(calls.some((p) => p.available_on === "2026-12-24")).toBe(true);
    expect(calls.some((p) => p.delivery_days)).toBe(false);
  });

  it("a link with a past date shows no date and sends none", async () => {
    params = { order_date: "2026-11-01" };
    await showPanel();
    expect(screen.queryByTestId("order-date-field")).toBeNull();
    expect(sentDates().filter(Boolean)).toEqual([]);
  });
});
