import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, waitFor, act } from "@testing-library/react";
import { Activity } from "react";
import { sortOnArrival } from "@/lib/mobile-discovery-toolbar";
import ProducersClient from "@/components/ProducersClient";

// MEH-4821: an order picked on a category page is applied on /producers, which can be
// a page kept hidden with the filters of an earlier visit.

const router = { replace: vi.fn(), push: vi.fn() };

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
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("next-intl", () => ({ useLocale: () => "he", useTranslations: (s) => (k) => (s ? `${s}.${k}` : k) }));
vi.mock("next/link", () => ({ default: ({ children, href }) => <a href={href}>{children}</a> }));
// Enumerated, not a Proxy: a Proxy's getter runs during ProducersClient's
// import and dereferences the JSX runtime before vitest has initialised it.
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
vi.mock("@/components/CategoryIcons", () => {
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

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  apiGet.mockClear();
});

describe("arrival on a kept list", () => {
  it("keeps the new page's category in the address", async () => {
    window.history.replaceState(null, "", "/producers?category=1");
    const ui = (mode) => <Activity mode={mode}><ProducersClient {...PROPS} /></Activity>;
    const v = render(ui("visible"));
    await act(async () => {});
    v.rerender(ui("hidden"));
    await act(async () => {});
    sortOnArrival("/producers", "newest");
    window.history.replaceState(null, "", "/producers?category=4");
    v.rerender(ui("visible"));
    await act(async () => {});
    await waitFor(() => expect(window.location.search).toBe("?category=4&sort=newest"));
    const last = apiGet.mock.calls.filter(([url]) => url === "/producers").at(-1)[1].params;
    expect(last).toMatchObject({ sort: "newest" });
    expect(JSON.stringify(last)).toContain("4");
  });
});
