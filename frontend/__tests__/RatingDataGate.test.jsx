import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import ProducersClient from "@/components/ProducersClient";
import {
  RATING_SORT_THRESHOLD,
  countRatedProducers,
  isRatingSortEnabled,
} from "@/lib/rating-gate";

/**
 * MEH-1864 — rating data gate.
 *
 * Pins the two halves of the acceptance criteria that a component test can
 * reach:
 *   (1) the classifier itself (lib/rating-gate.js) sorts a below-threshold
 *       catalog from an at-threshold one — run FIRST, because every assertion
 *       below is only worth reading if the classifier discriminates;
 *   (2) /producers offers no rating sort below the threshold, and a hand-typed
 *       ?sort=rating degrades to the default instead of sending a sort the UI
 *       never offered (the backend still answers that URL — untouched here).
 *
 * The above-threshold behaviour is pinned separately in
 * ProducersClientSort.test.jsx; this file's positive case exists only so the
 * negative ones are known to discriminate (a gate that hides the control in
 * BOTH states would pass every "absent" assertion here).
 */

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
vi.mock("next-intl", () => ({ useLocale: () => "he",
  useTranslations: (s) => (k) => (s ? `${s}.${k}` : k),
}));
vi.mock("next/link", () => ({
  default: ({ children, href }) => <a href={href}>{children}</a>,
}));
vi.mock("@phosphor-icons/react", () => ({
  ArrowsDownUp: () => null, // MEH-4821: «מיון» (ui/SortSelect.jsx)
  // MEH-3824: offer-switch icons (lib/chip-icons.js)
  ShoppingBagOpen: () => null,
  Basket: () => null,
  MapTrifold: (p) => <span {...p} />,
  SquaresFour: (p) => <span {...p} />,
  Rows: (p) => <span {...p} />,
  ShoppingBag: () => null, // MEH-4000: site_orders chip icon
  ShoppingBagOpen: () => null,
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
    Meat: Glyph,
    FishSimple: Glyph,
    Cheese: Glyph,
    Bread: Glyph,
    OliveOil: Glyph,
    Hive: Glyph,
  };
});
vi.mock("@/components/Breadcrumb", () => ({ default: () => null }));
vi.mock("@/components/ProducerCard", () => ({
  default: () => <div data-testid="card" />,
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

const apiGet = vi.fn(() =>
  Promise.resolve({ data: [], headers: { "x-total-count": "1" } }),
);
vi.mock("@/lib/api", () => ({ default: { get: (...a) => apiGet(...a) } }));

const BASE_PROPS = {
  initialItems: [{ id: "1", categories: [] }, { id: "2", categories: [] }],
  initialTotal: 2,
  initialPage: 1,
  totalPages: 1,
  perPage: 24,
};

const sortCalls = () =>
  apiGet.mock.calls.filter(
    ([url, cfg]) => url === "/producers" && cfg?.params?.sort !== undefined,
  );

// The rendered label for the rating option under the mocked translator —
// derived from the key the component asks for, never a copied literal.
const TOP_RATED_LABEL = "producers.sort.top_rated";

const producers = (ratedCount, unratedCount = 3) => [
  ...Array.from({ length: ratedCount }, (_, i) => ({
    id: `r${i}`,
    reviews_count: 1 + i,
    avg_rating: 4,
  })),
  ...Array.from({ length: unratedCount }, (_, i) => ({
    id: `u${i}`,
    reviews_count: 0,
    avg_rating: 0,
  })),
];

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  params = {};
  apiGet.mockClear();
});

// ── (1) classifier self-test — read this before trusting anything below ──
describe("rating-gate classifier (MEH-1864)", () => {
  it("counts only businesses carrying at least one review", () => {
    expect(countRatedProducers(producers(4))).toBe(4);
    // avg_rating alone must not qualify anything: reviews_count is the anchor.
    expect(
      countRatedProducers([{ reviews_count: 0, avg_rating: 5 }]),
    ).toBe(0);
    expect(countRatedProducers(null)).toBe(0);
    expect(countRatedProducers([])).toBe(0);
  });

  it("sorts below-threshold from at-threshold at exactly the boundary", () => {
    expect(isRatingSortEnabled(producers(RATING_SORT_THRESHOLD - 1))).toBe(false);
    expect(isRatingSortEnabled(producers(RATING_SORT_THRESHOLD))).toBe(true);
    expect(isRatingSortEnabled(producers(RATING_SORT_THRESHOLD + 1))).toBe(true);
  });

  it("is 5 businesses with >= 1 review", () => {
    expect(RATING_SORT_THRESHOLD).toBe(5);
  });
});

// ── (2) /producers sort UI ──
describe("/producers rating sort gate (MEH-1864)", () => {
  it("offers no rating sort below the threshold", () => {
    const { container } = render(
      <ProducersClient {...BASE_PROPS} ratingSortEnabled={false} />,
    );
    // MEH-2616: the control itself stays (daily + newest + distance); only the
    // rating option is gated. Its label must be absent from the whole subtree.
    expect(screen.queryByRole("option", { name: TOP_RATED_LABEL })).toBeNull();
    expect(container.textContent).not.toContain(TOP_RATED_LABEL);
  });

  it("offers it above the threshold — the gate discriminates", () => {
    const { container } = render(
      <ProducersClient {...BASE_PROPS} ratingSortEnabled />,
    );
    expect(screen.getByTestId("producers-sort")).toBeInTheDocument();
    expect(container.textContent).toContain(TOP_RATED_LABEL);
  });

  it("omits the rating option when the prop is omitted (fail-closed default)", () => {
    const { container } = render(<ProducersClient {...BASE_PROPS} />);
    expect(container.textContent).not.toContain(TOP_RATED_LABEL);
  });

  it("degrades a hand-typed ?sort=rating to the default while gated", async () => {
    params = { sort: "rating" };
    render(<ProducersClient {...BASE_PROPS} ratingSortEnabled={false} />);
    // No sorted refetch: the axis was never adopted, so the listing is the
    // plain default one. (The backend route itself is untouched — a direct
    // GET /producers?sort=rating still answers 200.)
    await waitFor(() => expect(apiGet).toHaveBeenCalled()); // mount settled
    // `sortCalls()` is the assertion that discriminates: the sibling case in
    // ProducersClientSort.test.jsx shows the SAME deep-link firing a
    // `sort=rating` fetch once the gate is open, so zero here is caused by the
    // gate and not by the deep link being inert.
    //
    // (An earlier revision also asserted `window.location.search` lacks
    // `sort=rating`. That passed for a second reason — beforeEach resets the
    // URL to "/" and the component only writes the URL on a user action — so
    // it was green regardless of the gate. Removed rather than kept as
    // decoration.)
    expect(sortCalls()).toHaveLength(0);
    expect(screen.getByTestId("producers-sort")).toHaveValue("daily");
  });
});
