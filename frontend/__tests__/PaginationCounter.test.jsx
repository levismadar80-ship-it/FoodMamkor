/**
 * MEH-159 — Pagination counter stays fresh after delete.
 * liveTotal updates from x-total-count header and /producers/count on focus.
 */
import { describe, it, expect, vi, afterEach, beforeAll } from "vitest";
import { render, act, screen } from "@testing-library/react";

// MEH-475 PR-C4a chunk 4a: mock next-intl. ProducersClient + sub-components
// (FilterEmptyState / CatalogEmptyState / PageOverflowState
// / ServerPageLinks) all call useTranslations(). Map keys this test asserts on;
// ICU plural strings resolve via simple substitution so {count} interpolations
// render naturally.
// MEH-819: ProducersClient now mounts EnSearchNotice, which pulls LanguageToggle
// -> @/i18n/navigation -> next-intl's createNavigation, which imports
// next/navigation for real and fails under the partial mocks in this file.
// Stubbed here; the notice's own contract lives in EnSearchNotice.test.jsx and
// its mount on /producers is pinned in ProducersClientSearch.test.jsx.
vi.mock("@/components/EnSearchNotice", () => ({ default: () => null }));
vi.mock("next-intl", () => ({ useLocale: () => "he",
  useTranslations: () => (key, vars) => {
    const flat = {
      "breadcrumb.home": "בית",
      "breadcrumb.all": "כל בתי העסק",
      "title.all": "כל בתי העסק",
      "discovery.found_count": `נמצאו ${vars?.count ?? 0} בתי עסק`,
      "discovery.all_count": `כל ${vars?.count ?? 0} בתי העסק`,
      "discovery.showing_count": `מציגות ${vars?.loaded ?? 0} מתוך ${vars?.total ?? 0} בתי עסק`,
      "discovery.all_shown": `הצגנו את כל ${vars?.count ?? 0} בתי העסק`,
      "discovery.loading_more_aria": "טוענת עוד בתי עסק",
      "filters.city_chip": "בעיר שלי",
      "filters.filter_by": "מסנן לפי:",
      "filters.clear_all": "נקי הכל",
    };
    return flat[key] ?? key;
  },
}));

// jsdom doesn't implement IntersectionObserver — stub it out.
beforeAll(() => {
  global.IntersectionObserver = class {
    observe() {}
    disconnect() {}
  };
});

// Minimal mock for ProducersClient dependencies
vi.mock("@/components/Breadcrumb", () => ({ default: () => null }));
vi.mock("@/components/ProducerCard", () => ({ default: () => null }));
vi.mock("@/components/ChipScrollRow", () => ({ default: () => null }));
vi.mock("@/components/LocationModal", () => ({ default: () => null }));
vi.mock("@/components/Skeleton", () => ({
  SkeletonProducerGrid: () => null,
}));
vi.mock("@/lib/producer-filters", () => ({
  // MEH-2767: the one chip gate. Identity — these specs do not exercise gating.
  visibleAxisChips: ({ chips }) => chips,
  // MEH-1862: ProducersClient now imports this to attach FilterSheet group
  // metadata, and a partial vi.mock throws on any export it omits (same
  // reason the MEH-1881 names above are stubbed). Identity is the right
  // stub here: these specs never open the sheet, so the group a chip would
  // be filed under is irrelevant, while dropping chips would not be.
  withChipGroups: (chips = []) => chips,
  buildChipParams: vi.fn(() => ({})),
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
  // MEH-1934: same rule as OPEN_NOW_CHIP_MIN above — a partial vi.mock throws
  // on any export the component imports. An empty GATED_DIET_KEYS keeps these
  // specs chip-agnostic; the helper returns [] to match.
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
  useUserCity: () => ({ setCity: vi.fn() }),
  useUserCityInRender: () => null,
}));
vi.mock("@/lib/recently-viewed", () => ({
  getRecentlyViewedIds: vi.fn(() => []),
}));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));

vi.mock("next/navigation", () => ({
  useSearchParams: () => ({ get: () => null, getAll: () => [] }),
  useRouter: () => ({ replace: vi.fn() }),
}));

const apiGetSpy = vi.fn();
vi.mock("@/lib/api", () => ({
  default: { get: (...args) => apiGetSpy(...args) },
}));

import ProducersClient from "@/components/ProducersClient";

const INITIAL_ITEMS = [{ id: "1", name: "עסק א", city: "חיפה", slug: "a", status: "approved" }];

function makeProps(overrides = {}) {
  return {
    initialItems: INITIAL_ITEMS,
    initialTotal: 50,
    initialPage: 1,
    totalPages: 3,
    perPage: 24,
    ...overrides,
  };
}

describe("MEH-159 — liveTotal pagination counter", () => {
  afterEach(() => vi.clearAllMocks());

  it("shows initialTotal on first render", () => {
    apiGetSpy.mockResolvedValue({ data: [], headers: {} });
    render(<ProducersClient {...makeProps()} />);
    expect(screen.getByText(/מתוך 50/)).toBeInTheDocument();
  });

  it("updates counter when /producers/count returns fresh value on tab focus", async () => {
    apiGetSpy.mockResolvedValue({ data: { count: 45 }, headers: {} });

    render(<ProducersClient {...makeProps({ initialTotal: 50 })} />);
    expect(screen.getByText(/מתוך 50/)).toBeInTheDocument();

    await act(async () => {
      Object.defineProperty(document, "visibilityState", {
        value: "visible",
        writable: true,
        configurable: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });

    expect(screen.getByText(/מתוך 45/)).toBeInTheDocument();
  });

  it("does not update on visibilitychange when tab is hidden", async () => {
    apiGetSpy.mockResolvedValue({ data: { count: 30 }, headers: {} });

    render(<ProducersClient {...makeProps({ initialTotal: 50 })} />);

    await act(async () => {
      Object.defineProperty(document, "visibilityState", {
        value: "hidden",
        writable: true,
        configurable: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });

    // /producers/count should NOT have been called when hidden
    const countCalls = apiGetSpy.mock.calls.filter(([url]) => url === "/producers/count");
    expect(countCalls).toHaveLength(0);
    expect(screen.getByText(/מתוך 50/)).toBeInTheDocument();
  });
});

// Staging 22/12 (nav-throttled.spec.ts): on a busy phone the browser hands the
// observer «not yet» and «now» in one call. Reading only the first of the two
// left the list at 24 of 33 with its end in full view.
describe("the next page when two observer entries land together", () => {
  it("loads it when the last of them is in view", async () => {
    const original = global.IntersectionObserver;
    const callbacks = [];
    global.IntersectionObserver = class {
      constructor(callback) { callbacks.push(callback); }
      observe() {}
      disconnect() {}
    };
    try {
      apiGetSpy.mockResolvedValue({ data: [], headers: {} });
      render(<ProducersClient {...makeProps()} />);
      apiGetSpy.mockClear();
      await act(async () => {
        callbacks.at(-1)([{ isIntersecting: false }, { isIntersecting: true }]);
      });
      expect(apiGetSpy).toHaveBeenCalledWith("/producers", { params: expect.objectContaining({ offset: 24 }) });
    } finally {
      global.IntersectionObserver = original;
    }
  });
});
