import { describe, it, expect, vi, afterEach, beforeAll, beforeEach } from "vitest";
import { screen, fireEvent, waitFor, within } from "@testing-library/react";
import { withTopBar } from "./helpers/top-bar";
import ProducersClient from "@/components/ProducersClient";

// MEH-1081 (MEH-1077 DISC-04): /producers gains a canonical category axis —
// a radio chip row (ChipScrollRow variant="category") backed by ?category=<id>
// (backend: producers.py:56 `category: int`, join on ProducerCategory.category_id).
// These tests pin the four contracts: chip click → URL + fetch param,
// deep-link hydration, compose with a toggle chip, and clear-all reset.
// MEH-1084 (MEH-1077 DISC-06): category *selection* now uses router.push
// (Back cancels the category → prior view); "all"/clear + chip/city/search
// refinement stay router.replace. The assertions below check the verb, not
// just the URL string.

const router = { replace: vi.fn(), push: vi.fn() };
let params = {}; // drives useSearchParams().get(key)

// MEH-819: ProducersClient now mounts EnSearchNotice, which pulls LanguageToggle
// -> @/i18n/navigation -> next-intl's createNavigation, which imports
// next/navigation for real and fails under the partial mocks in this file.
// Stubbed here; the notice's own contract lives in EnSearchNotice.test.jsx and
// its mount on /producers is pinned in ProducersClientSearch.test.jsx.
// MEH-2767: the chip gate counts the unfiltered snapshot hook; see the helper.
// MEH-4519: `realSnapshot.on` runs the real hook, for the case that counts requests.
const realSnapshot = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/use-catalog-snapshot", async (importOriginal) => {
  const real = await importOriginal();
  const { catalogSnapshotMock } = await import("./helpers/catalog-snapshot");
  return {
    ...catalogSnapshotMock,
    resetCatalogSnapshotCache: real.resetCatalogSnapshotCache,
    fetchCatalogSnapshot: real.fetchCatalogSnapshot,
    useCatalogSnapshot: (...args) =>
      (realSnapshot.on ? real : catalogSnapshotMock).useCatalogSnapshot(...args),
  };
});
vi.mock("@/components/EnSearchNotice", () => ({ default: () => null }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => ({
    get: (k) => {
      const v = params[k];
      return v == null ? null : Array.isArray(v) ? v[0] : v;
    },
    // MEH-1465: category is read via getAll (repeated ?category=). A test may
    // seed params.category as a string (legacy single) or an array (multi).
    getAll: (k) => {
      const v = params[k];
      return v == null ? [] : Array.isArray(v) ? v : [v];
    },
  }),
}));
vi.mock("next-intl", () => ({ useLocale: () => "he",
  useTranslations: (s) => Object.assign((k) => (s ? `${s}.${k}` : k), { has: () => false }),
}));
vi.mock("next/link", () => ({ default: ({ children, href }) => <a href={href}>{children}</a> }));
vi.mock("@phosphor-icons/react", () => ({
  Info: () => null, // the ⓘ beside an option that has an explanation (FilterOption.jsx)
  Check: () => null, // the tick of an option that is on (FilterOption.jsx)
  ShoppingBagOpen: () => null, // MEH-3080: the surprise-bag sign (SearchOffers.jsx)
  // MEH-3824: offer-switch icons (lib/chip-icons.js)
  Basket: () => null,
  ShoppingBag: () => null, // MEH-4000: site_orders chip icon
  CalendarCheck: () => null, // MEH-4475: open_saturday chip icon
  UsersThree: () => null,
  PersonSimpleWalk: () => null, // 15/12: pickup (lib/fulfillment-icons.js)
  Ticket: () => null, // 15/12: experiences
  ChefHat: () => null,
  Crosshair: () => null,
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

// MEH-1441: category chips get a 16px CATEGORY_ICONS glyph. Stub the icon module
// (like CategorySelector.test.jsx) so the real Phosphor imports it pulls don't
// need to be added to the partial mock above. Category-tint: lib/map-categories.js
// (imported by ProducersClient for the tint lookup) pulls these named glyphs too,
// so the strict mock must export them (never rendered here — used as CATEGORY_STYLES
// icon refs only).
vi.mock("@/components/CategoryIcons", () => {
  const Glyph = (p) => <span data-testid="cat-glyph" {...p} />;
  return {
    CATEGORY_GLYPHS: { meat: Glyph, honey: Glyph },
    Meat: Glyph,
    FishSimple: Glyph,
    Cheese: Glyph,
    Bread: Glyph,
    OliveOil: Glyph,
    Hive: Glyph,
  };
});

vi.mock("@/components/Breadcrumb", () => ({ default: () => null }));
vi.mock("@/components/ProducerCard", () => ({ default: ({ statedCategory }) => <div data-testid="card" data-stated={statedCategory} /> }));
// Interactive stand-in: renders one button per chip so tests can click chips
// in BOTH rows (category radio + boolean toggles) and read active state.
vi.mock("@/components/ChipScrollRow", () => ({
  default: ({ chips, variant, activeKey, activeKeys = {}, onChipClick }) => (
    <div data-testid={`chip-row-${variant}`}>
      {chips.map((c) => (
        <button
          key={c.key}
          // MEH-1465: category now passes an activeKeys Set (multi-select); the
          // toggle row still passes an object. Read whichever applies.
          data-active={String(
            variant === "category"
              ? activeKeys instanceof Set
                ? activeKeys.has(c.key)
                : c.key === activeKey
              : !!activeKeys[c.key],
          )}
          onClick={() => onChipClick(c.key)}
        >
          {c.label}
        </button>
      ))}
    </div>
  ),
}));
vi.mock("@/components/LocationModal", () => ({
  // eslint-disable-next-line design-system/no-html-button -- a test double, not a control on the site
  default: ({ open, onClearLocation }) => (open ? <button type="button" onClick={onClearLocation}>clear the city</button> : null),
}));
vi.mock("@/components/Skeleton", () => ({ SkeletonProducerGrid: () => null }));
vi.mock("@/lib/use-user-city", () => ({
  readUserCity: () => null,
  useUserCity: () => ({ setCity: vi.fn(), clearCity: vi.fn() }),
  useUserCityInRender: () => null,
}));
vi.mock("@/lib/recently-viewed", () => ({ getRecentlyViewedIds: () => [] }));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));

// MEH-2783: the row shows the /map department GROUPS. «בשר» (id 1) → the meat
// group, «דבש» (id 18, slug honey) → the pantry group; the ids on the wire are
// unchanged, so every URL/fetch assertion below is the pre-MEH-2783 one.
const CATEGORIES = [
  { id: 1, name: "בשר", slug: "meat", emoji: null, requires_license: false },
  { id: 18, name: "דבש", slug: "honey", emoji: null, requires_license: false },
];
const MEAT = "map_category_chips.meat";
const PANTRY = "map_category_chips.pantry";

vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn((path) => {
      if (path === "/categories") return Promise.resolve({ data: CATEGORIES });
      if (path === "/producers/count") return Promise.resolve({ data: { count: 0 } });
      return Promise.resolve({ data: [], headers: { "x-total-count": "0" } });
    }),
  },
}));

import api from "@/lib/api";
import { resetCatalogSnapshot } from "./helpers/catalog-snapshot";
import { resetCatalogSnapshotCache } from "@/lib/use-catalog-snapshot";

const show = withTopBar("/producers");

// MEH-1088 Part A: category chips with 0 approved producers are hidden once the
// catalog is fully loaded. These tests exercise the chips, so the fixture seeds
// one producer per category (בשר, דבש) — otherwise the empty catalog would
// (correctly) hide both chips. totalPages:1 → catalog fully loaded at mount.
const PROPS = {
  initialItems: [
    { id: "11111111-1111-1111-1111-111111111111", name: "עסק בשר", categories: [{ id: 1, name: "בשר" }] },
    { id: "22222222-2222-2222-2222-222222222222", name: "עסק דבש", categories: [{ id: 18, name: "דבש" }] },
  ],
  initialTotal: 2,
  initialPage: 1,
  totalPages: 1,
  perPage: 12,
};

// MEH-1294: syncUrl now mirrors via the shallow History API. Spy on
// pushState/replaceState — the MEH-1084 verb distinction is preserved
// (pushState = category selection, replaceState = refinement/clear). The
// url is the 3rd arg to history.{push,replace}State(state, title, url).
const pushSpy = vi.spyOn(window.history, "pushState");
const replaceSpy = vi.spyOn(window.history, "replaceState");
const lastReplaceUrl = () => replaceSpy.mock.calls.at(-1)?.[2] ?? "";
const lastPushUrl = () => pushSpy.mock.calls.at(-1)?.[2] ?? "";
// The list's own reads: the panel's numbers (facets=true, lib/use-facet-counts.js)
// are asked of the same path before the panel opens, and are not counted here.
const producersCalls = () =>
  api.get.mock.calls
    .filter(([path, opts]) => path === "/producers" && !opts?.params?.facets)
    .map(([, opts]) => opts?.params ?? {});

// jsdom doesn't implement IntersectionObserver — stub it (the infinite-scroll
// effect mounts one when hasMore is true, e.g. the totalPages>1 case below).
beforeAll(() => {
  global.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

beforeEach(() => {
  // reset the jsdom URL so the same-URL guard starts from a clean slate.
  window.history.replaceState(null, "", "/");
  pushSpy.mockClear();
  replaceSpy.mockClear();
  // MEH-4431: mockReset, not mockClear. The «rows from the server shell» cases
  // make /categories never answer (mockImplementation); a clear kept that, and
  // every case after them waited for a category row that never came. Reset
  // puts back the factory's answers above (vitest 3+) and drops the calls.
  api.get.mockReset();
  // The gated-chips case leaves the shared snapshot «pending».
  resetCatalogSnapshot();
  params = {};
});

describe("/producers category axis (MEH-1081)", () => {
  it("clicking a category chip pushes ?category=<id> (Back cancels) and fetches with the id", async () => {
    show(<ProducersClient {...PROPS} />);
    const row = await screen.findByTestId("chip-row-category");
    fireEvent.click(within(row).getByText(PANTRY));
    // MEH-1084: category selection is a push (new view), not a replace.
    expect(lastPushUrl()).toContain("category=18");
    expect(lastReplaceUrl()).not.toContain("category=18");
    await waitFor(() => {
      expect(producersCalls().some((p) => String(p.category) === "18")).toBe(true);
    });
  });

  it("deep-link ?category=18 hydrates: chip active + mount fetch carries the id", async () => {
    params = { category: "18" };
    show(<ProducersClient {...PROPS} />);
    // MEH-1465: the category renders ONLY in the chip row now (the removable
    // strip tag was removed) — scope to the row for the active-state assertion.
    const row = await screen.findByTestId("chip-row-category");
    const chip = within(row).getByText(PANTRY);
    expect(chip.dataset.active).toBe("true");
    await waitFor(() => {
      expect(producersCalls().some((p) => String(p.category) === "18")).toBe(true);
    });
  });

  // A short filtered list offers the way out. 15/12 the line also named the
  // category («בשר ודגים · 3 בתי עסק»); 26/12 it is the count alone.
  it("a chosen category: the count alone on the line, the name in the heading, and a short list offers every business", async () => {
    params = { category: "18" };
    const honey = PROPS.initialItems[1];
    api.get.mockImplementation((path) => {
      if (path === "/categories") return Promise.resolve({ data: CATEGORIES });
      if (path === "/producers/count") return Promise.resolve({ data: { count: 2 } });
      return Promise.resolve({ data: [honey], headers: { "x-total-count": "1" } });
    });
    show(<ProducersClient {...PROPS} />);
    const counter = await screen.findByTestId("producers-results-counter");
    // 26/12: the line is the count alone; the lit chip names the category.
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(PANTRY));
    expect(counter.textContent).not.toContain(PANTRY);
    expect(counter.textContent).not.toContain(" · ");
    expect(counter.className).not.toContain("sr-only");
    const few = await screen.findByTestId("producers-few-results");
    expect(few.textContent).toContain("producers.few_results.hint");
    expect(within(few).getByRole("button", { name: "producers.title.all" })).toBeTruthy();
    // The page heading names the category (desktop showed «כל בתי העסק»
    // above a chosen «בשר ודגים», 15/12).
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(PANTRY);
    expect(counter.querySelector(".md\\:hidden")).toBeNull();
  });

  // The heading names one chosen category, so a card does not say it again. A
  // search or a second category takes it out of the heading: the card says it.
  it.each([
    ["one category", { category: "18" }, "18"],
    ["one category and a search", { category: "18", q: "דבש" }, null],
    ["two categories", { category: ["1", "18"] }, null],
    ["none", {}, null],
  ])("%s: the cards are told what the heading already says", async (_, chosen, stated) => {
    params = chosen;
    api.get.mockImplementation((path) => Promise.resolve(path === "/categories" ? { data: CATEGORIES } : { data: PROPS.initialItems, headers: { "x-total-count": "2" } }));
    show(<ProducersClient {...PROPS} />);
    await screen.findByTestId("chip-row-category");
    const said = () => screen.getAllByTestId("card").map((card) => card.getAttribute("data-stated"));
    await waitFor(() => expect(said()).toEqual([stated, stated]));
  });

  it("no category chosen → the count alone, and no widen hint", async () => {
    show(<ProducersClient {...PROPS} />);
    const counter = await screen.findByTestId("producers-results-counter");
    expect(counter.textContent).not.toContain(" · ");
    // MEH-4467: h1 → the count as level 2 → the cards (h3), no skipped level.
    expect(counter.closest('[role="heading"]')?.getAttribute("aria-level")).toBe("2");
    expect(screen.queryByTestId("producers-few-results")).toBeNull();
  });

  it("category composes with a toggle chip — both in URL and fetch params", async () => {
    // MEH-1259: was the "אורגני" toggle (now removed) — use "ללא גלוטן".
    show(<ProducersClient {...PROPS} />);
    const row = await screen.findByTestId("chip-row-category");
    fireEvent.click(within(row).getByText(PANTRY));
    // MEH-1862: the attribute axes moved off the toggle row into the FilterSheet,
    // so reaching one now means opening the sheet first. The point of the case —
    // that a category and an attribute COMPOSE into one URL and one fetch — is
    // unchanged; only the path to the control is.
    fireEvent.click(screen.getByTestId("header-filters-button"));
    await screen.findByTestId("filter-sheet-body");
    await waitFor(() => expect(screen.queryByTestId("filter-sheet-choices-pending")).toBeNull());
    fireEvent.click(screen.getByTestId("chip-gluten_free"));
    const url = lastReplaceUrl();
    expect(url).toContain("category=18");
    expect(url).toContain("gluten_free=1");
    await waitFor(() => {
      expect(
        producersCalls().some((p) => String(p.category) === "18" && p.gluten_free === true),
      ).toBe(true);
    });
  });

  it("the 'all' sentinel + clear-all drop the category via replace; re-select pushes", async () => {
    params = { category: "18" };
    show(<ProducersClient {...PROPS} />);
    const row = await screen.findByTestId("chip-row-category");
    // "all" returns to baseline → replace (no history push → no double-Back).
    fireEvent.click(within(row).getByText("producers.filters.category_all_short"));
    expect(lastReplaceUrl()).not.toContain("category=");
    // re-select a real category → push carries the id.
    fireEvent.click(within(row).getByText(PANTRY));
    expect(lastPushUrl()).toContain("category=18");
    // Selecting only a category already has a reset in its category row.
    expect(screen.queryByTestId("producers-clear-all")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("header-filters-button"));
    await screen.findByTestId("filter-sheet-body");
    await waitFor(() => expect(screen.queryByTestId("filter-sheet-choices-pending")).toBeNull());
    fireEvent.click(screen.getByTestId("chip-gluten_free"));
    // With two different refinements, the combined reset is useful.
    fireEvent.click(screen.getByTestId("producers-clear-all"));
    expect(lastReplaceUrl()).not.toContain("category=");
  });
});

describe("/producers category multi-select OR (MEH-1465)", () => {
  // Parse category values from a mirrored URL — using getAll so "category=1"
  // is NOT mistaken for "category=18" via a substring toContain match.
  const catParams = (url) => new URLSearchParams(url.split("?")[1] || "").getAll("category");
  const lastFetchCategory = () => producersCalls().at(-1)?.category;

  it("selecting two categories unions them: both active, both in URL, both fetched", async () => {
    show(<ProducersClient {...PROPS} />);
    const row = await screen.findByTestId("chip-row-category");
    fireEvent.click(within(row).getByText(MEAT)); // id 1
    fireEvent.click(within(row).getByText(PANTRY)); // id 18
    // adding grows the set → push; URL carries repeated ?category=.
    expect(catParams(lastPushUrl())).toEqual(["1", "18"]);
    expect(within(row).getByText(MEAT).dataset.active).toBe("true");
    expect(within(row).getByText(PANTRY).dataset.active).toBe("true");
    await waitFor(() => {
      const c = lastFetchCategory();
      expect(Array.isArray(c) && c.includes("1") && c.includes("18")).toBe(true);
    });
  });

  it("re-tapping a selected category removes just that one (replace, union shrinks)", async () => {
    show(<ProducersClient {...PROPS} />);
    const row = await screen.findByTestId("chip-row-category");
    fireEvent.click(within(row).getByText(MEAT));
    fireEvent.click(within(row).getByText(PANTRY));
    // re-tap בשר → removed; only דבש remains. Shrinking → replace, not push.
    fireEvent.click(within(row).getByText(MEAT));
    expect(catParams(lastReplaceUrl())).toEqual(["18"]);
    expect(within(row).getByText(MEAT).dataset.active).toBe("false");
    expect(within(row).getByText(PANTRY).dataset.active).toBe("true");
    await waitFor(() => expect(lastFetchCategory()).toEqual(["18"]));
  });

  it("multi-value deep-link ?category=1&category=18 hydrates both chips active + fetches both", async () => {
    params = { category: ["1", "18"] };
    show(<ProducersClient {...PROPS} />);
    const row = await screen.findByTestId("chip-row-category");
    expect(within(row).getByText(MEAT).dataset.active).toBe("true");
    expect(within(row).getByText(PANTRY).dataset.active).toBe("true");
    await waitFor(() => {
      const c = lastFetchCategory();
      expect(Array.isArray(c) && c.includes("1") && c.includes("18")).toBe(true);
    });
  });

  it('"הכל" clears the whole union in one tap', async () => {
    params = { category: ["1", "18"] };
    show(<ProducersClient {...PROPS} />);
    const row = await screen.findByTestId("chip-row-category");
    fireEvent.click(within(row).getByText("producers.filters.category_all_short"));
    expect(catParams(lastReplaceUrl())).toEqual([]);
    expect(within(row).getByText(MEAT).dataset.active).toBe("false");
    expect(within(row).getByText(PANTRY).dataset.active).toBe("false");
  });
});

describe("MEH-1088 Part A — hide zero-producer category chips", () => {
  // Catalog fully loaded (totalPages 1) with ONLY a בשר producer → the דבש
  // category (0 approved producers) must not render as a dead-end chip.
  const ONLY_MEAT = [
    { id: "11111111-1111-1111-1111-111111111111", name: "עסק בשר", categories: [{ id: 1, name: "בשר" }] },
  ];

  it("hides a category with 0 approved producers; keeps 'הכל' and non-empty ones", async () => {
    show(<ProducersClient {...PROPS} initialItems={ONLY_MEAT} initialTotal={1} />);
    const row = await screen.findByTestId("chip-row-category");
    expect(within(row).getByText("producers.filters.category_all_short")).toBeInTheDocument();
    expect(within(row).getByText(MEAT)).toBeInTheDocument();
    expect(within(row).queryByText(PANTRY)).toBeNull();
  });

  it("keeps a URL-active category visible even at 0 producers (clear flow intact)", async () => {
    params = { category: "18" }; // דבש active via URL, but no דבש producer loaded
    show(<ProducersClient {...PROPS} initialItems={ONLY_MEAT} initialTotal={1} />);
    const row = await screen.findByTestId("chip-row-category");
    expect(within(row).getByText(PANTRY)).toBeInTheDocument();
    expect(within(row).getByText(PANTRY).dataset.active).toBe("true");
  });

  it("does NOT hide any category while the catalog is not fully loaded (more pages)", async () => {
    // totalPages 2 → hasMore true → nothing filtered (a later page may hold דבש).
    show(<ProducersClient {...PROPS} initialItems={ONLY_MEAT} initialTotal={20} totalPages={2} />);
    const row = await screen.findByTestId("chip-row-category");
    expect(within(row).getByText(MEAT)).toBeInTheDocument();
    expect(within(row).getByText(PANTRY)).toBeInTheDocument();
  });
});

describe("/producers — removing city/search preserves the category selection (MEH-1470)", () => {
  const catParams = (url) => new URLSearchParams(url.split("?")[1] || "").getAll("category");
  const lastFetchCategory = () => producersCalls().at(-1)?.category;

  it("removing the city chip keeps the 2 selected categories (URL + fetch)", async () => {
    params = { city: "חיפה" }; // city seeded from the URL → the lit city chip renders
    show(<ProducersClient {...PROPS} />);
    const row = await screen.findByTestId("chip-row-category");
    fireEvent.click(within(row).getByText(MEAT)); // id 1
    fireEvent.click(within(row).getByText(PANTRY)); // id 18
    // remove the city through its one control, the header's (MEH-2428)
    fireEvent.click(screen.getByTestId("header-bar-location"));
    fireEvent.click(await screen.findByText("clear the city"));
    // the two categories survive — URL keeps repeated ?category=, city is gone
    expect(catParams(lastReplaceUrl())).toEqual(["1", "18"]);
    expect(lastReplaceUrl()).not.toContain("city=");
    await waitFor(() => {
      const c = lastFetchCategory();
      expect(Array.isArray(c) && c.includes("1") && c.includes("18")).toBe(true);
    });
  });

  it("removing the search chip keeps the selected category", async () => {
    params = { q: "עגבניה" };
    show(<ProducersClient {...PROPS} />);
    const row = await screen.findByTestId("chip-row-category");
    fireEvent.click(within(row).getByText(PANTRY)); // id 18
    fireEvent.click(screen.getByTestId("active-search-chip"));
    expect(catParams(lastReplaceUrl())).toEqual(["18"]);
    expect(lastReplaceUrl()).not.toContain("q=");
    await waitFor(() => expect(lastFetchCategory()).toEqual(["18"]));
  });
});

// MEH-2428: the filtered city shows once — on its lit chip in the toggle row.
// The control line used to repeat it as "× 📍 חיפה" (the same filter twice),
// and that tag cleared the city without the delivery day.
describe("/producers — a city filter has one control (MEH-2428)", () => {
  it("?city=חיפה → exactly one button names the city, and it is the header's", async () => {
    params = { city: "חיפה", vegetarian: "1" };
    show(<ProducersClient {...PROPS} />);
    await screen.findByTestId("chip-row-category");
    // The empty list below names every filter too; the bar has one control.
    const empty = screen.queryByTestId("producers-filter-empty");
    const named = screen.getAllByRole("button").filter((b) => b.textContent.includes("חיפה") && !empty?.contains(b));
    expect(named).toHaveLength(1);
    expect(named[0]).toBe(screen.getByTestId("header-bar-location"));
    // Control: the vegetarian filter is drawn (the empty list names it), so
    // the single match above is not an unrendered page.
    expect(within(empty).getByTestId("producers-empty-filter-vegetarian")).toBeInTheDocument();
  });
});

// MEH-4063: both rows come from the server shell, so they are in the first
// render and do not arrive after the paint. The reads still run afterwards.
describe("/producers — rows from the server shell (MEH-4063)", () => {
  it("with initialCategories the category row is in the first render, before /categories answers", () => {
    api.get.mockImplementation((path) => {
      if (path === "/categories") return new Promise(() => {}); // never answers
      if (path === "/producers/count") return Promise.resolve({ data: { count: 0 } });
      return Promise.resolve({ data: [], headers: { "x-total-count": "0" } });
    });
    show(<ProducersClient {...PROPS} initialCategories={CATEGORIES} />);
    // No await: the row must not depend on any request.
    expect(within(screen.getByTestId("chip-row-category")).getByText(MEAT)).toBeTruthy();
    expect(api.get.mock.calls.some(([path]) => path === "/categories")).toBe(true);
  });

  it("without initialCategories the first render has no category chips (the old first frame)", () => {
    api.get.mockImplementation((path) => {
      if (path === "/categories") return new Promise(() => {});
      return Promise.resolve({ data: [], headers: { "x-total-count": "0" } });
    });
    show(<ProducersClient {...PROPS} />);
    expect(screen.queryByText(MEAT)).toBeNull();
  });

  it("a malformed initialCategories is ignored, not rendered", () => {
    api.get.mockImplementation((path) => {
      if (path === "/categories") return new Promise(() => {});
      return Promise.resolve({ data: [], headers: { "x-total-count": "0" } });
    });
    show(<ProducersClient {...PROPS} initialCategories={{ detail: "boom" }} />);
    expect(screen.queryByText(MEAT)).toBeNull();
  });
});

describe("/producers — gated chips from the server's counts (MEH-4063)", () => {
  const toggleKeys = () =>
    screen.queryAllByTestId(/^producers-promoted-chip-/).map((el) => el.getAttribute("data-testid"));
  const pending = async () => {
    const { snapshotState } = await import("./helpers/catalog-snapshot");
    snapshotState.catalog = null;
    snapshotState.status = "pending";
  };

  it("the server's counts add the gated chips to the first render while the snapshot is pending", async () => {
    await pending();
    const without = show(<ProducersClient {...PROPS} />);
    const before = toggleKeys();
    without.unmount();
    show(<ProducersClient {...PROPS} initialChipGate={{ counts: { vegan: 5, site_orders: 1 }, complete: true }} />);
    const after = toggleKeys();
    expect(before).not.toContain("producers-promoted-chip-site_orders");
    expect(after).toContain("producers-promoted-chip-site_orders");
    expect(after).toEqual(expect.arrayContaining(before));
  });
});

describe("/producers — the whole catalog is asked for only when it is needed (MEH-4519)", () => {
  const GATE = { counts: { vegan: 5 }, complete: true };
  beforeEach(() => {
    realSnapshot.on = true;
    resetCatalogSnapshotCache();
  });
  afterEach(() => {
    realSnapshot.on = false;
  });

  it("with the server's counts: no GET /producers on load, one when the filter sheet opens", async () => {
    show(<ProducersClient {...PROPS} initialChipGate={GATE} />);
    // The control: the page's own mount reads did run.
    await waitFor(() => expect(api.get.mock.calls.map(([path]) => path)).toContain("/categories"));
    expect(producersCalls()).toHaveLength(0);
    const filters = screen.getByTestId("header-filters-button");
    fireEvent.click(filters);
    await waitFor(() => expect(producersCalls()).toHaveLength(1));
    // Closed and opened again: the same answer, no second request.
    fireEvent.click(filters);
    fireEvent.click(filters);
    await waitFor(() => expect(filters).toHaveAttribute("aria-expanded", "true"));
    expect(producersCalls()).toHaveLength(1);
  });

  it.each(["pointerEnter", "touchStart", "focus"])("%s on the filters button asks before the click, once", async (event) => {
    show(<ProducersClient {...PROPS} initialChipGate={GATE} />);
    const filters = screen.getByTestId("header-filters-button");
    fireEvent[event](filters);
    expect(producersCalls()).toHaveLength(1);
    fireEvent.click(filters);
    await waitFor(() => expect(filters).toHaveAttribute("aria-expanded", "true"));
    expect(producersCalls()).toHaveLength(1);
  });

  it("without them (the server read failed) the browser asks on load, as before", async () => {
    show(<ProducersClient {...PROPS} />);
    await waitFor(() => expect(producersCalls()).toHaveLength(1));
  });
});
