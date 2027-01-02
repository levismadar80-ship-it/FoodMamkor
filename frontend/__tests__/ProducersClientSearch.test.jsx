import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import ProducersClient from "@/components/ProducersClient";
import ProducersResultsCount from "@/components/ProducersResultsCount";
import { readCorrectedQuery } from "@/lib/corrected-query";
import api from "@/lib/api";

// MEH-830: characterization for the /producers free-text search (MEH-820 #1164),
// shipped without coverage. Pins: (1) submitting the box commits the term to the
// URL as ?q= via router.replace (ProducersClient.jsx:221-223,98-108); (2) ?focus=1
// focuses the input on mount (ProducersClient.jsx:80-85).

const router = { replace: vi.fn(), push: vi.fn() };
let params = {}; // drives useSearchParams().get(key)

import { SWRConfig } from "swr";

vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => ({
    get: (k) => (k in params ? params[k] : null),
    // MEH-1465: categoryFilter inits via getAll (repeated ?category=).
    getAll: (k) => (k in params ? [params[k]] : []),
  }),
}));
vi.mock("next-intl", () => ({ useTranslations: (s) => (k) => (s ? `${s}.${k}` : k), useLocale: () => "he" }));
vi.mock("next/link", () => ({ default: ({ children, href }) => <a href={href}>{children}</a> }));
// MEH-990: ProducersClient now renders MapPin/Plant/Leaf icons too (Emoji LOCK
// swap of 📍🌱🌿) — mock all four so the partial mock doesn't throw on render.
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
  Sparkle: () => null,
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
  CaretDown: (p) => <span {...p} />, // MEH-1483: sort-select caret
  // MEH-1418: chip leading icons (via lib/chip-icons.js).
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
  // Category-tint: ProducersClient now imports CATEGORY_STYLES from
  // lib/map-categories.js, which pulls FlowerTulip from Phosphor.
  FlowerTulip: (p) => <span {...p} />,
}));

// MEH-1441: ProducersClient now imports CATEGORY_ICONS for the category-chip
// glyphs. Stub the icon module so its real Phosphor imports don't need adding
// to the partial mock above (search wiring here doesn't render category glyphs).
// Category-tint: lib/map-categories.js (imported by ProducersClient for the tint
// lookup) pulls these named glyphs too, so the strict mock must export them.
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

// Child components — render nothing meaningful; we only test the search wiring.
vi.mock("@/components/Breadcrumb", () => ({ default: () => null }));
vi.mock("@/components/ProducerCard", () => ({ default: () => <div data-testid="card" /> }));
vi.mock("@/components/ChipScrollRow", () => ({ default: () => null }));
vi.mock("@/components/LocationModal", () => ({ default: () => null }));
vi.mock("@/components/Skeleton", () => ({ SkeletonProducerGrid: () => <div data-testid="skeleton-grid" /> }));
// MEH-819: the /en search-locale notice moved here from /search. The locale
// gate (renders on /en, nothing on /he) is the component's own contract and
// is pinned both ways in EnSearchNotice.test.jsx; this file pins only that
// /producers mounts it at all, since a dropped mount is invisible to that test.
vi.mock("@/components/EnSearchNotice", () => ({ default: () => <div data-testid="en-search-notice-mount" /> }));
// MEH-4562: the note's own copy and button are pinned in
// SearchCorrectionNote.test.jsx; here only what /producers hands it.
vi.mock("@/components/SearchCorrectionNote", () => ({
  default: ({ corrected, original, onSearchAsTyped, testId }) => (
    <div data-testid={testId}>
      {corrected}|{original}
      <button type="button" onClick={onSearchAsTyped}>as-typed</button>
    </div>
  ),
}));

// Filter lib — neutralize chips so syncUrl only handles q.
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
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: [], headers: { "x-total-count": "0" } })) },
}));

const PROPS = { initialItems: [], initialTotal: 0, initialPage: 1, totalPages: 1, perPage: 12 };

beforeEach(() => {
  api.get.mockReset();
  api.get.mockImplementation(() => Promise.resolve({ data: [], headers: { "x-total-count": "0" } }));
  // MEH-1294: syncUrl now writes via window.history.replaceState — reset the
  // jsdom URL each test so assertions read a clean starting search string.
  window.history.replaceState(null, "", "/");
  params = {};
});

describe("ProducersClient free-text search (MEH-830)", () => {
  it("submitting the box writes the term to the URL as ?q= via router.replace", () => {
    render(<ProducersClient {...PROPS} />);
    const box = screen.getByRole("searchbox");
    fireEvent.change(box, { target: { value: "גבינה" } });
    fireEvent.submit(box.closest("form"));
    // MEH-1294: syncUrl mirrors via window.history.replaceState — assert the
    // resulting URL directly (transport-agnostic).
    expect(window.location.search).toContain(`q=${encodeURIComponent("גבינה")}`);
  });

  it("trims whitespace and an empty term clears q (URL has no q=)", () => {
    render(<ProducersClient {...PROPS} />);
    const box = screen.getByRole("searchbox");
    fireEvent.change(box, { target: { value: "   " } });
    fireEvent.submit(box.closest("form"));
    // MEH-1294: an empty term leaves no q= in the URL (the same-URL guard may
    // skip the write when the URL is already clean — either way, no q=).
    expect(window.location.search).not.toContain("q=");
  });

  it("?focus=1 focuses the search input on mount", () => {
    params = { focus: "1" };
    render(<ProducersClient {...PROPS} />);
    expect(screen.getByRole("searchbox")).toHaveFocus();
  });

  it("no focus param → input is not auto-focused", () => {
    params = {};
    render(<ProducersClient {...PROPS} />);
    expect(screen.getByRole("searchbox")).not.toHaveFocus();
  });

  it("mounts EnSearchNotice next to the search box (MEH-819: /search is gone)", () => {
    render(<ProducersClient {...PROPS} />);
    expect(screen.getByTestId("en-search-notice-mount")).toBeInTheDocument();
  });

  // MEH-3153: an Enter before React hydrates is a NATIVE GET submit of this
  // form. The fallback only keeps the term if the field is named q — measured
  // on WebKit (iPhone run): without the name the page reloaded as /producers?
  // and the typed word was gone.
  it("the native (pre-hydration) submit carries the term as q", () => {
    render(<ProducersClient {...PROPS} />);
    const box = screen.getByRole("searchbox");
    fireEvent.change(box, { target: { value: "לחם" } });
    expect(new FormData(box.closest("form")).get("q")).toBe("לחם");
  });

  // MEH-3153: React replays an Enter that arrived during hydration BEFORE the
  // typed text reaches state, so the submit must read the field itself.
  it("a submit whose text never reached state (no change event) still writes ?q=", () => {
    render(<ProducersClient {...PROPS} />);
    const box = screen.getByRole("searchbox");
    box.value = "דבש"; // DOM only — what the visitor typed before hydration
    fireEvent.submit(box.closest("form"));
    expect(window.location.search).toContain(`q=${encodeURIComponent("דבש")}`);
  });

  // Rule 44, MEH-4467: a shared ?q= link has no results before its first
  // fetch. The server HTML (and so the first frame) is the skeleton, not
  // «נמצאו 0» over an empty grid.
  it("a shared ?q= link's first frame is the skeleton, not a zero count", () => {
    params = { q: "לחם" };
    const view = renderToString(<ProducersClient {...PROPS} />);
    expect(view).toContain('data-testid="skeleton-grid"');
    expect(view).not.toContain("discovery.found_count");
  });

  it("hydrates the box from an existing ?q= param", () => {
    params = { q: "לחם" };
    render(<ProducersClient {...PROPS} />);
    expect(screen.getByRole("searchbox")).toHaveValue("לחם");
  });
});

// MEH-4562: the backend corrected a misspelt word («שמן זיית» → «שמן זית») and
// said so in X-Corrected-Query; the page shows the note above the list, and
// «לחפש בכל זאת» asks again with as_typed.
// MEH-3080: the row above the businesses obeys the filters that can be true of an offer.
describe("offers the search found, beside the filters", () => {
  const offers = [
    { kind: "event", id: "e1", title: "שוק איכרים", city: "חיפה" },
    { kind: "group_buy", id: "g1", title: "שמן בקבוצה", city: "עכו" },
    { kind: "event", id: "e2", title: "יום קטיף", city: "בנימינה" },
  ];
  it.each([
    ["the words alone: all of them", { q: "אוכל" }, ["/events/e1", "/group-buys/g1", "/events/e2"]],
    ["with a city: only that city's", { q: "אוכל", city: "חיפה" }, ["/events/e1"]],
    ["with a city saved under its short name", { q: "אוכל", city: "בנימינה-גבעת עדה" }, ["/events/e2"]],
    ["with a category, which no offer has: none", { q: "אוכל", category: "2" }, []],
  ])("%s", async (_name, query, expected) => {
    params = query;
    api.get.mockImplementation((path) => Promise.resolve({ data: path === "/search" ? { offers } : [], headers: { "x-total-count": "0" } }));
    render(<SWRConfig value={{ provider: () => new Map() }}><ProducersClient {...PROPS} /></SWRConfig>);
    await waitFor(() => expect(api.get.mock.calls.some(([path]) => path === "/search")).toBe(true));
    const links = () => {
      const row = screen.queryByTestId("search-offer-row");
      return row ? within(row).getAllByRole("link").map((link) => link.getAttribute("href")) : [];
    };
    // The list is drawn only once the offers are in, so an empty row is an answer.
    await waitFor(() => { expect(screen.queryByTestId("skeleton-grid")).toBeNull(); expect(links()).toEqual(expected); });
  });
});

describe("ProducersClient spelling correction note (MEH-4562)", () => {
  const corrected = (q) =>
    Promise.resolve({
      data: [{ id: "1", name: "בית הבד" }],
      headers: { "x-total-count": "1", "x-corrected-query": encodeURIComponent(q) },
    });

  it("shows the corrected query next to what was typed", async () => {
    api.get.mockImplementation(() => corrected("שמן זית"));
    params = { q: "שמן זיית" };
    render(<ProducersClient {...PROPS} />);
    const note = await screen.findByTestId("producers-search-correction");
    expect(note).toHaveTextContent("שמן זית|שמן זיית");
  });

  it("no header, no note", async () => {
    params = { q: "שמן זית" };
    render(<ProducersClient {...PROPS} />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByTestId("producers-search-correction")).toBeNull();
  });

  it("«search as typed» asks again with as_typed and drops the note", async () => {
    api.get.mockImplementation(() => corrected("שמן זית"));
    params = { q: "שמן זיית" };
    render(<ProducersClient {...PROPS} />);
    await screen.findByTestId("producers-search-correction");
    api.get.mockImplementation(() => Promise.resolve({ data: [], headers: { "x-total-count": "0" } }));
    fireEvent.click(screen.getByText("as-typed"));
    await waitFor(() =>
      expect(screen.queryByTestId("producers-search-correction")).toBeNull(),
    );
    const last = api.get.mock.calls.at(-1);
    expect(last[1].params).toMatchObject({ q: "שמן זיית", as_typed: true });
  });

  it("a new query is corrected again (as_typed is for one query only)", async () => {
    api.get.mockImplementation(() => corrected("שמן זית"));
    params = { q: "שמן זיית" };
    render(<ProducersClient {...PROPS} />);
    await screen.findByTestId("producers-search-correction");
    fireEvent.click(screen.getByText("as-typed"));
    const box = screen.getByRole("searchbox");
    fireEvent.change(box, { target: { value: "גבינע" } });
    fireEvent.submit(box.closest("form"));
    const last = api.get.mock.calls.at(-1);
    expect(last[1].params.q).toBe("גבינע");
    expect(last[1].params.as_typed).toBeUndefined();
  });

  it("the same typo searched again later is corrected again (A, B, then A)", async () => {
    api.get.mockImplementation(() => corrected("שמן זית"));
    params = { q: "שמן זיית" };
    render(<ProducersClient {...PROPS} />);
    await screen.findByTestId("producers-search-correction");
    fireEvent.click(screen.getByText("as-typed"));
    const box = screen.getByRole("searchbox");
    for (const term of ["גבינע", "שמן זיית"]) {
      fireEvent.change(box, { target: { value: term } });
      fireEvent.submit(box.closest("form"));
    }
    const last = api.get.mock.calls.at(-1);
    expect(last[1].params.q).toBe("שמן זיית");
    expect(last[1].params.as_typed).toBeUndefined();
  });
});

describe("readCorrectedQuery (MEH-4562)", () => {
  it("decodes the percent-encoded Hebrew header", () => {
    expect(readCorrectedQuery({ "x-corrected-query": encodeURIComponent("שמן זית") })).toBe("שמן זית");
  });
  it("absent or broken is null", () => {
    expect(readCorrectedQuery({})).toBeNull();
    expect(readCorrectedQuery(undefined)).toBeNull();
    expect(readCorrectedQuery({ "x-corrected-query": "%E0%A4%A" })).toBeNull();
  });
});

describe("ProducersClient: a guess by meaning is not shown as a match (15/12, Baymard)", () => {
  const answer = (headers) => Promise.resolve({ data: [{ id: "1", name: "משק" }], headers: { "x-total-count": "1", ...headers } });

  it("X-Search-Related: «לא מצאנו» heading, then the suggestion line", async () => {
    api.get.mockImplementation(() => answer({ "x-search-related": "1" }));
    params = { q: "zzzzqq" };
    render(<ProducersClient {...PROPS} />);
    const block = await screen.findByTestId("producers-search-related");
    expect(within(block).getByRole("heading")).toHaveTextContent("producers.title.search_none");
    expect(block).toHaveTextContent("producers.title.search_related");
  });

  it("a real match keeps the plain results heading, without the query repeated", async () => {
    api.get.mockImplementation(() => answer({}));
    params = { q: "דבש" };
    render(<ProducersClient {...PROPS} />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByTestId("producers-search-related")).toBeNull();
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1).toHaveTextContent("producers.title.search_results");
    expect(h1).not.toHaveTextContent("דבש");
  });
});

// MEH-4709: the control line (count · search chip · «נקו הכל» · sort) is a
// flex-wrap row. With no count while the list loaded, chip + sort fit on one
// line at 393px; when the count arrived the sort wrapped to a second line and
// the grid jumped 34px (CLS 0.16, producers.spec.ts:604). The count's slot is
// held from the first frame, so the row holds the same items before and after.
describe("search control line keeps the count's slot while loading (MEH-4709)", () => {
  const ONE = { id: "00000000-0000-4000-8000-000000000001", slug: "a", name: "א", city: "ת", categories: [], images: [] };
  const line = () => screen.getByTestId("producers-control-line");

  it("loading → a slot where the count goes; loaded with results → the count in its place, slot gone", async () => {
    params = { q: "גבינה" };
    let answer;
    api.get.mockImplementation((url) =>
      url === "/producers"
        ? new Promise((r) => { answer = r; })
        : Promise.resolve({ data: [], headers: { "x-total-count": "0" } }),
    );
    render(<ProducersClient {...PROPS} />);
    expect(within(line()).getByTestId("producers-results-counter-slot")).toBeInTheDocument();
    expect(within(line()).queryByTestId("producers-results-counter")).toBeNull();
    answer({ data: [ONE], headers: { "x-total-count": "1" } });
    await waitFor(() => expect(within(line()).getByTestId("producers-results-counter")).toBeInTheDocument());
    expect(within(line()).queryByTestId("producers-results-counter-slot")).toBeNull();
  });

  it("loaded with 0 results → neither slot nor count (the empty state takes over)", async () => {
    params = { q: "גבינה" };
    render(<ProducersClient {...PROPS} />);
    await waitFor(() => expect(within(line()).queryByTestId("producers-results-counter-slot")).toBeNull());
    expect(within(line()).queryByTestId("producers-results-counter")).toBeNull();
  });

  it("regression pin (passes on the old code too): no active filter → no slot, the count comes with the server page", () => {
    render(<ProducersClient {...PROPS} initialItems={[ONE]} initialTotal={1} />);
    expect(screen.queryByTestId("producers-results-counter-slot")).toBeNull();
  });
});

// MEH-4709: the slot's rule on its own, one case per cell of text × loading.
describe("ProducersResultsCount slot rule (MEH-4709)", () => {
  const cases = [
    { text: null, loading: true, slot: true, count: false },
    { text: null, loading: false, slot: false, count: false },
    { text: "נמצאו 3 בתי עסק", loading: true, slot: false, count: true },
    { text: "נמצאו 3 בתי עסק", loading: false, slot: false, count: true },
  ];
  it.each(cases)("text=$text loading=$loading → slot=$slot count=$count", ({ text, loading, slot, count }) => {
    render(<ProducersResultsCount text={text} loading={loading} withDot={false} />);
    expect(!!screen.queryByTestId("producers-results-counter-slot")).toBe(slot);
    expect(!!screen.queryByTestId("producers-results-counter")).toBe(count);
  });
});
