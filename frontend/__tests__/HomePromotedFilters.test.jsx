import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, renderHook, act } from "@testing-library/react";
import { HomeProducersGrid } from "@/app/[locale]/home/HomeProducersGrid";
import { useHomePage } from "@/lib/use-home-page";
import { CHIPS_CONFIG } from "@/lib/producer-filters";
import { heChipCopy } from "./helpers/he-chip-copy";
import api from "@/lib/api";
import { Check } from "@phosphor-icons/react";

/**
 * MEH-2173 — the homepage filter row as "promoted + all".
 *
 * Two promoted chips (מאומת · משלוח) plus a "סינון" button opening the
 * SAME FilterSheet /map and /producers mount. Every other axis lives in the
 * sheet; a non-promoted axis that is on shows as a removable tag in the
 * "מסנן לפי:" row, while a promoted one shows its state on its own chip.
 *
 * The real FilterSheet is rendered, not a stand-in. The single most likely way
 * for this feature to ship broken is the wiring BETWEEN the two components —
 * a sheet mounted with the wrong chip set, or a toggle that writes a second
 * copy of the state — and a mock is exactly the thing that cannot see it.
 *
 * ── The gap this file does NOT close ──
 *
 * Everything here runs in jsdom, so it is evidence about structure and wiring,
 * never about layout. The meta-row COUNT the card asks for is a rendered-height
 * question and is measured in qa-meh2173-promoted-filters.mjs [deleted probe, docs/media-archive.md] against a real
 * browser; no assertion below should be read as covering it.
 */

// MEH-2767: the chip gate counts the unfiltered snapshot hook; see the helper.
import { setCatalogSnapshot } from "./helpers/catalog-snapshot";
import { FILTER_AXES } from "@/lib/filter-taxonomy";
vi.mock("@/lib/use-catalog-snapshot", async () =>
  (await import("./helpers/catalog-snapshot")).catalogSnapshotMock);
vi.mock("@/lib/use-chip-copy", async () => (await import("./helpers/he-chip-copy")).chipCopyMock);
vi.mock("next-intl", () => ({
  useTranslations: () => (key, values) =>
    values && values.count !== undefined ? `${key}#${values.count}` : key,
}));
vi.mock("next/link", () => ({
  default: ({ children, href, ...p }) => <a href={href} {...p}>{children}</a>,
}));
vi.mock("framer-motion", () => ({
  useInView: () => true,
  motion: {
    div: ({ children, initial, whileInView, viewport, transition, ...p }) => (
      <div {...p}>{children}</div>
    ),
  },
}));
vi.mock("@/components/ProducerCard", () => ({ default: () => <div /> }));
vi.mock("@/components/Skeleton", () => ({ SkeletonProducerGrid: () => <div /> }));
// MEH-3748: the Link mock records the prefetch prop; useRouter exposes the
// prefetch spy the intent hook calls.
const navPrefetch = vi.hoisted(() => vi.fn());
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, prefetch, ...p }) => <a href={typeof href === "string" ? href : href?.pathname} data-prefetch={String(prefetch)} {...p}>{children}</a>, 
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: navPrefetch }),
}));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/use-user-city", () => ({
  readUserCity: () => null,
  useUserCity: () => ({ setCity: vi.fn() }),
  useUserCityInRender: () => null,
}));
vi.mock("@/lib/recently-viewed", () => ({ getRecentlyViewedIds: () => [] }));
vi.mock("@/lib/friday-mode", () => ({ isFridayMode: () => false }));
vi.mock("@/lib/featured-producer", () => ({ selectFeaturedProducer: () => null }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: [] })) },
}));
const router = { replace: vi.fn(), push: vi.fn() };
// MEH-2714: the home grids read the route via usePathname (route-memory).
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/" }));

/** The pair the card promotes. Asserted against the component's rendered
 *  output, never imported from it — a test that imports the constant it is
 *  checking passes for any value of that constant. */
// MEH-2598: the shared service trio (lib/map-chips SERVICE_CHIP_KEYS). on_site
// is data-gated and this fixture's catalog carries none, so two render.
const PROMOTED = ["has_delivery", "pickup_points"];

const producers = Array.from({ length: 12 }, (_, i) => ({ id: i + 1 }));

// MEH-2767: the gate counts the snapshot — make it the rendered fixture.
const props = (overrides = {}) =>
  (setCatalogSnapshot(overrides.producers ?? producers), propsBase(overrides));
const propsBase = (overrides = {}) => ({
  producers,
  producersLoading: false,
  visibleProducers: producers,
  hasMore: false,
  visibleCount: producers.length,
  filters: { category: [], delivery_city: "", delivery_days: [] },
  chips: {},
  categories: [],
  showNewUserHint: false,
  fridayMode: false,
  onRemoveChip: vi.fn(),
  onToggleChip: vi.fn(),
  onClearChips: vi.fn(),
  filterSheetOpen: false,
  onToggleFilterSheet: vi.fn(),
  onCloseFilterSheet: vi.fn(),
  onClearCategory: vi.fn(),
  onLoadMore: () => {},
  onSurprise: () => {},
  hasProducers: true,
  geoActive: false,
  cityActive: "",
  daysActive: [],
  onClearDays: () => {},
  onSelectDay: () => {},
  ...overrides,
});

const promotedChips = () => screen.queryAllByTestId(/^home-promoted-chip-/);
const tags = () => screen.queryAllByTestId(/^home-active-filter-/);

describe("MEH-2173 — the promoted row", () => {
  it("renders EXACTLY the promoted service chips (on_site gated off), and no other attribute chip", () => {
    render(<HomeProducersGrid {...props()} />);
    const keys = promotedChips().map((el) =>
      el.getAttribute("data-testid").replace("home-promoted-chip-", ""),
    );
    // The count is the assertion. `toHaveLength(2)` is what fails if a third
    // axis is promoted; listing the two without counting them would pass on a
    // row of eight.
    expect(keys).toHaveLength(2);
    expect(keys).toEqual(PROMOTED);
  });

  it("labels each promoted chip from the taxonomy, not from a local string", () => {
    render(<HomeProducersGrid {...props()} />);
    for (const key of PROMOTED) {
      const expected = heChipCopy(CHIPS_CONFIG.find((c) => c.key === key)).label;
      expect(expected).toBeTruthy(); // a missing message must not pass as ""
      expect(screen.getByTestId(`home-promoted-chip-${key}`).textContent).toContain(expected);
    }
  });

  it("a promoted chip toggles IN PLACE — it does not navigate", () => {
    const p = props();
    render(<HomeProducersGrid {...p} />);
    fireEvent.click(screen.getByTestId("home-promoted-chip-has_delivery"));
    // MEH-2537: the row tags its taps ("row") so analytics can tell them from
    // the sheet's switches, which call the same handler with the key alone.
    expect(p.onToggleChip).toHaveBeenCalledWith("has_delivery", "row");
    expect(router.push).not.toHaveBeenCalled();
  });

  it("shows a promoted chip's active state on the chip itself", () => {
    render(<HomeProducersGrid {...props({ chips: { has_delivery: true } })} />);
    expect(screen.getByTestId("home-promoted-chip-has_delivery").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("home-promoted-chip-pickup_points").getAttribute("aria-pressed")).toBe("false");
  });

  // Sapir 11/12: with a delivery city set every result already delivers there
  // (`delivery_city` is strict), so «משלוח» steps out; a lit one stays so it
  // can be turned off; with no city both chips are there.
  it("with a delivery city, «משלוח» steps out of the row; «איסוף עצמי» stays", () => {
    render(<HomeProducersGrid {...props({ cityActive: "חיפה" })} />);
    expect(screen.queryByTestId("home-promoted-chip-has_delivery")).toBeNull();
    expect(screen.getByTestId("home-promoted-chip-pickup_points")).toBeTruthy();
  });

  it("with a delivery city, a lit «משלוח» stays so it can be turned off", () => {
    render(<HomeProducersGrid {...props({ cityActive: "חיפה", chips: { has_delivery: true } })} />);
    expect(screen.getByTestId("home-promoted-chip-has_delivery").getAttribute("aria-pressed")).toBe("true");
  });

  // MEH-2500: selection is not colour-only — a lit promoted chip swaps its
  // glyph for a check; an unlit one keeps its own glyph.
  it("a lit promoted chip shows a check in place of its glyph", () => {
    const check = (() => {
      const { container, unmount } = render(<Check size={16} weight="bold" />);
      const html = container.querySelector("svg").innerHTML;
      unmount();
      return html;
    })();
    render(<HomeProducersGrid {...props({ chips: { has_delivery: true } })} />);
    const svgOf = (key) => screen.getByTestId(`home-promoted-chip-${key}`).querySelectorAll("svg");
    expect(svgOf("has_delivery")).toHaveLength(1);
    expect(svgOf("has_delivery")[0].innerHTML).toBe(check);
    expect(svgOf("pickup_points")).toHaveLength(1);
    expect(svgOf("pickup_points")[0].innerHTML).not.toBe(check);
  });

  // MEH-2500 reversed "promoted included": a lit promoted chip sits beside the
  // trigger, so counting it read as one more filter hidden in the sheet.
  it("counts only the active axes NOT on screen — a lit promoted chip is not in « · N»", () => {
    render(<HomeProducersGrid {...props({ chips: { has_delivery: true, vegan: true } })} />);
    expect(screen.getByTestId("home-filters-button").textContent).toMatch(/· 1$/);
  });

  it("a promoted chip alone → no count on the trigger", () => {
    render(<HomeProducersGrid {...props({ chips: { has_delivery: true } })} />);
    expect(screen.getByTestId("home-filters-button").textContent).not.toMatch(/\d/);
  });

  it("shows no count at all when nothing is active", () => {
    render(<HomeProducersGrid {...props()} />);
    expect(screen.getByTestId("home-filters-button").textContent).not.toMatch(/\d/);
  });
});

describe("MEH-2173 — the sheet", () => {
  it("the trigger is closed by default and asks to open", () => {
    const p = props();
    render(<HomeProducersGrid {...p} />);
    const btn = screen.getByTestId("home-filters-button");
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector("#filter-sheet-panel")).toBeNull();
    fireEvent.click(btn);
    expect(p.onToggleFilterSheet).toHaveBeenCalled();
  });

  it("renders the real panel when open, carrying the home axes", () => {
    render(<HomeProducersGrid {...props({ filterSheetOpen: true })} />);
    expect(document.querySelector("#filter-sheet-panel")).not.toBeNull();
    // Every axis the flat row used to offer is still reachable — the card's
    // "no removal of any filter capability" line, asserted rather than assumed.
    for (const chip of CHIPS_CONFIG) {
      // Gated axes (zero-data catalog in this fixture) are hidden by design.
      // MEH-2767: read off the taxonomy's `gate` field — the one declaration.
      if (FILTER_AXES[chip.key].gate) continue;
      // MEH-4379: a refinement is reached through its parent (FilterSheet.test).
      if (FILTER_AXES[chip.key].parent) continue;
      expect(screen.getByTestId(`chip-${chip.key}`)).toBeTruthy();
    }
  });

  it("a switch inside the sheet drives the SAME handler the promoted chips do", () => {
    // MEH-2767: vegan is count-gated, so the catalog has to carry it.
    const vegan = producers.map((x) => ({ ...x, has_vegan_products: true }));
    const p = props({ filterSheetOpen: true, producers: vegan });
    render(<HomeProducersGrid {...p} />);
    fireEvent.click(screen.getByTestId("chip-vegan"));
    expect(p.onToggleChip).toHaveBeenCalledWith("vegan");
    // And the promoted axis inside the sheet reaches the identical handler —
    // one state, so the surface chip and its twin switch cannot disagree.
    fireEvent.click(screen.getByTestId("chip-has_delivery"));
    expect(p.onToggleChip).toHaveBeenCalledWith("has_delivery");
  });

  it("reflects active state inside the sheet for a promoted axis", () => {
    render(<HomeProducersGrid {...props({ filterSheetOpen: true, chips: { has_delivery: true } })} />);
    expect(screen.getByTestId("chip-has_delivery").getAttribute("aria-checked")).toBe("true");
  });
});

describe("MEH-2173 — the applied-filter strip", () => {
  it("tags a NON-promoted active axis, removably", () => {
    const p = props({ chips: { vegan: true } });
    render(<HomeProducersGrid {...p} />);
    const tag = screen.getByTestId("home-active-filter-vegan");
    expect(tag).toBeTruthy();
    fireEvent.click(tag);
    expect(p.onRemoveChip).toHaveBeenCalledWith("vegan");
  });

  it("does NOT tag a promoted axis — its state shows on its own chip", () => {
    render(<HomeProducersGrid {...props({ chips: { has_delivery: true } })} />);
    expect(screen.queryByTestId("home-active-filter-has_delivery")).toBeNull();
    // ...and the state is still visible somewhere, which is the half that makes
    // the line above a de-duplication rather than a disappearance.
    expect(screen.getByTestId("home-promoted-chip-has_delivery").getAttribute("aria-pressed")).toBe("true");
  });

  it("5-state (0 items): a promoted-only filter leaves NO orphan 'מסנן לפי:' row", () => {
    // The row's old condition was "any chip is active", which with only a
    // promoted axis on would print the label with an empty list after it — a
    // heading for a set with nothing in it.
    render(<HomeProducersGrid {...props({ chips: { has_delivery: true } })} />);
    expect(tags()).toHaveLength(0);
    expect(screen.queryByText("home.producers.filter_prefix")).toBeNull();
  });

  it("5-state (1 item): one non-promoted axis renders the row with exactly one tag", () => {
    render(<HomeProducersGrid {...props({ chips: { vegan: true } })} />);
    expect(tags()).toHaveLength(1);
    expect(screen.getByText("home.producers.filter_prefix")).toBeTruthy();
  });

  it("5-state (many): promoted + two non-promoted → the row carries the TWO", () => {
    render(
      <HomeProducersGrid
        {...props({ chips: { has_delivery: true, vegan: true, gluten_free: true } })}
      />,
    );
    const keys = tags().map((el) =>
      el.getAttribute("data-testid").replace("home-active-filter-", ""),
    );
    expect(keys).toHaveLength(2);
    expect(new Set(keys)).toEqual(new Set(["vegan", "gluten_free"]));
  });
});

describe("MEH-2173 — the state behind it (useHomePage)", () => {
  beforeEach(() => {
    api.get.mockClear();
    window.sessionStorage.clear();
    window.localStorage.clear();
    window.history.replaceState(null, "", "/");
  });

  const lastProducersCall = () =>
    api.get.mock.calls.findLast(([path]) => path === "/producers");

  it("handleToggleChip turns an axis ON: state, URL and the fetch all move", () => {
    const { result } = renderHook(() => useHomePage());
    act(() => result.current.handleToggleChip("vegan"));
    expect(result.current.chips.vegan).toBe(true);
    expect(window.location.search).toContain("vegan=1");
    expect(lastProducersCall()[1].params).toMatchObject({ vegan: true });
  });

  it("...and OFF again, dropping the param from both the URL and the fetch", () => {
    const { result } = renderHook(() => useHomePage());
    act(() => result.current.handleToggleChip("vegan"));
    act(() => result.current.handleToggleChip("vegan"));
    expect(result.current.chips.vegan).toBe(false);
    expect(window.location.search).not.toContain("vegan");
    expect(lastProducersCall()[1].params.vegan).toBeUndefined();
  });

  it("handleRemoveChip and handleToggleChip share ONE path (same params shape)", () => {
    const { result } = renderHook(() => useHomePage());
    act(() => result.current.handleToggleChip("vegan"));
    const viaToggle = lastProducersCall()[1].params;
    act(() => result.current.handleRemoveChip("vegan"));
    act(() => result.current.handleToggleChip("vegan"));
    expect(lastProducersCall()[1].params).toEqual(viaToggle);
  });

  // MEH-4379: × on the «כשרות מאומתת» tag clears its refinements too, so no
  // hidden ?kashrut_dairy keeps narrowing the list.
  it("removing kosher also drops its refinements from the fetch", () => {
    const { result } = renderHook(() => useHomePage());
    act(() => result.current.handleToggleChip("kosher"));
    act(() => result.current.handleToggleChip("kashrut_meat"));
    expect(lastProducersCall()[1].params).toMatchObject({ kosher: true, kashrut_dairy: "meat" });
    act(() => result.current.handleRemoveChip("kosher"));
    expect(result.current.chips.kashrut_meat).toBe(false);
    expect(lastProducersCall()[1].params.kashrut_dairy).toBeUndefined();
  });

  it("a promoted axis uses home's OWN param name in the URL (?delivery=1)", () => {
    // has_delivery serialises as `delivery` on home (filter-taxonomy homeParam).
    // A test that only checked the fetch would miss a broken URL round-trip.
    const { result } = renderHook(() => useHomePage());
    act(() => result.current.handleToggleChip("has_delivery"));
    expect(window.location.search).toContain("delivery=1");
    expect(lastProducersCall()[1].params).toMatchObject({ has_delivery: true });
  });

  it("keeps the city + day context when an attribute changes (MEH-1470)", () => {
    const { result } = renderHook(() => useHomePage());
    act(() => result.current.handleCitySelected("חיפה"));
    act(() => result.current.handleDaySelected("שישי"));
    act(() => result.current.handleToggleChip("vegan"));
    expect(lastProducersCall()[1].params).toMatchObject({
      delivery_city: "חיפה",
      delivery_days: ["שישי"],
      vegan: true,
    });
  });

  it("handleClearChips clears every attribute and KEEPS the city", () => {
    const { result } = renderHook(() => useHomePage());
    act(() => result.current.handleCitySelected("חיפה"));
    act(() => result.current.handleToggleChip("vegan"));
    act(() => result.current.handleToggleChip("verified"));
    act(() => result.current.handleClearChips());
    expect(Object.values(result.current.chips).some(Boolean)).toBe(false);
    expect(result.current.filters.delivery_city).toBe("חיפה");
    expect(lastProducersCall()[1].params).toMatchObject({ delivery_city: "חיפה" });
  });

  it("the sheet's open state opens, closes, and starts closed", () => {
    const { result } = renderHook(() => useHomePage());
    expect(result.current.filterSheetOpen).toBe(false);
    act(() => result.current.toggleFilterSheet());
    expect(result.current.filterSheetOpen).toBe(true);
    act(() => result.current.closeFilterSheet());
    expect(result.current.filterSheetOpen).toBe(false);
  });

  it("hydrates a deep link and surfaces it as state (?vegan=1)", () => {
    window.history.replaceState(null, "", "/?vegan=1");
    const { result } = renderHook(() => useHomePage());
    expect(result.current.chips.vegan).toBe(true);
  });
});

describe("MEH-2598 — home «הצגה במפה» carries the active filters", () => {
  it("is a bare /map link when no filter is on", () => {
    render(<HomeProducersGrid {...props()} />);
    expect(screen.getByTestId("home-map-link").getAttribute("href")).toBe("/map");
  });

  it("carries the active chips in the /map vocabulary (has_delivery, not home's ?delivery)", () => {
    render(<HomeProducersGrid {...props({ chips: { has_delivery: true, vegan: true } })} />);
    expect(screen.getByTestId("home-map-link").getAttribute("href")).toBe("/map?has_delivery=1&vegan=1");
  });
});

describe("MEH-3748 — «הצגה במפה» is not prefetched on sight, only on touch", () => {
  it("carries prefetch={false}: /map is static, a viewport prefetch pulled its whole payload (~76 KB)", () => {
    render(<HomeProducersGrid {...props()} />);
    expect(screen.getByTestId("home-map-link").getAttribute("data-prefetch")).toBe("false");
  });

  it("a touch prefetches the same href the link opens", () => {
    navPrefetch.mockClear();
    render(<HomeProducersGrid {...props({ chips: { vegan: true } })} />);
    expect(navPrefetch).not.toHaveBeenCalled();
    fireEvent.touchStart(screen.getByTestId("home-map-link"));
    expect(navPrefetch).toHaveBeenCalledWith("/map?vegan=1");
  });
});

// MEH-4063: the wiring, not the rule (the rule is AxisGateFromServer.test.js).
// While the browser's snapshot is still pending, the grid must hand the
// server's counts to the gate, or the gated chips arrive after the paint.
describe("MEH-4063 — gated chips from the server's counts while the snapshot is pending", () => {
  const pending = async () => {
    const { snapshotState } = await import("./helpers/catalog-snapshot");
    snapshotState.catalog = null;
    snapshotState.status = "pending";
  };
  const gate = { counts: { on_site: 5, site_orders: 1 }, complete: true };
  const keys = () => promotedChips().map((el) => el.getAttribute("data-testid").replace("home-promoted-chip-", ""));

  it("control: no server counts → the gated promoted chips are absent", async () => {
    await pending();
    render(<HomeProducersGrid {...propsBase()} />);
    expect(keys()).toEqual(PROMOTED);
  });

  it("with the server's counts the gated promoted chips are in the first render", async () => {
    await pending();
    render(<HomeProducersGrid {...propsBase({ initialChipGate: gate })} />);
    expect(keys()).toContain("site_orders"); // MEH-4222: on_site left
    expect(keys().length).toBeGreaterThan(PROMOTED.length);
  });
});
