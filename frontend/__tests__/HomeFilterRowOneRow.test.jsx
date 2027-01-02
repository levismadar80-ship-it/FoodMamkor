import { useHeaderDiscoveryToolbar } from "@/lib/mobile-discovery-toolbar";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, renderHook, act, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { HomeProducersGrid } from "@/app/[locale]/home/HomeProducersGrid";
import HomeFilterPanel from "@/app/[locale]/home/HomeFilterPanel";
import { showReal } from "./helpers/real-dynamic";
import { useHomePage } from "@/lib/use-home-page";
import { trackEvent } from "@/lib/analytics";
import { israelToday } from "@/lib/israel-date";

/**
 * MEH-2537 — the home filter row is ONE row: «סינון» first, then the two
 * promoted chips, then the delivery-day chip (which used to sit alone on a
 * second row). The day panel renders BELOW the row, outside it, because on a
 * phone the row scrolls sideways and an in-row panel would be clipped by it.
 *
 * jsdom: structure and wiring only. The one-row claim at 320/375/440/1440 is a
 * layout question, measured in a real browser (qa-artifacts/MEH-2537/).
 */
// MEH-2767: the chip gate counts the unfiltered snapshot hook; see the helper.
// The panel's code loads when it is opened; here it is there at once.
vi.mock("next/dynamic", async () => ({ default: (await import("./helpers/real-dynamic")).realDynamic() }));
vi.mock("@/components/ui/window-chunk", () => ({ windowChunk: (load) => load, WindowLoading: () => null }));
showReal({ HomeFilterPanel });
vi.mock("@/lib/use-catalog-snapshot", async () =>
  (await import("./helpers/catalog-snapshot")).catalogSnapshotMock);
vi.mock("next-intl", () => ({
  useLocale: () => "he",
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
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, prefetch, ...p }) => <a href={typeof href === "string" ? href : href?.pathname} {...p}>{children}</a>, 
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/use-user-city", () => ({
  readUserCity: () => null,
  useUserCity: () => ({ setCity: vi.fn() }),
  useUserCityInRender: () => null,
}));
vi.mock("@/lib/recently-viewed", async (importOriginal) => ({
  ...(await importOriginal()), getRecentlyViewedIds: () => [] }));
vi.mock("@/lib/friday-mode", () => ({ isFridayMode: () => false }));
vi.mock("@/lib/featured-producer", () => ({ selectFeaturedProducer: () => null }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: [] })) },
}));
const router = { replace: vi.fn(), push: vi.fn() };
// MEH-2714: the home grids read the route via usePathname (route-memory).
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/" }));


const producers = Array.from({ length: 12 }, (_, i) => ({ id: i + 1 }));

const props = (overrides = {}) => ({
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
  onSelectDay: vi.fn(),
  ...overrides,
});


const row = () => screen.getByTestId("home-filter-row");

describe("the compact row holds no date control", () => {
  it("the row holds the place pill and «סינון» only; the day chip is not in the row", () => {
    render(<HomeProducersGrid {...props()} />);
    expect(row()).toContainElement(screen.getByTestId("home-filters-button"));
    expect(screen.queryByTestId("delivery-day-chip")).toBeNull();
    // the fallback place pill (no location slot passed) + «סינון»
    expect(within(row()).getAllByRole("button")).toHaveLength(2);
  });

  // eslint-disable-next-line no-restricted-syntax -- the test's own date, on the clock the hook reads; nothing is hydrated here
  const today = israelToday();
  it("«מתי?» leads the «סינון» panel, and its pick goes to onWhen (MEH-4074)", () => {
    const p = props({ onWhen: vi.fn(), filterSheetOpen: true });
    render(<HomeProducersGrid {...p} />);
    const dates = within(screen.getByRole("dialog")).getByTestId("order-date-row");
    expect(row().contains(dates)).toBe(false);
    fireEvent.click(within(dates).getByText("today"));
    expect(p.onWhen).toHaveBeenCalledExactlyOnceWith(today);
  });

  it("no date: no tag; a date: one tag, and its ✕ clears only the date", () => {
    const p = props({ onWhen: vi.fn() });
    const { rerender } = render(<HomeProducersGrid {...p} />);
    expect(screen.queryByTestId("home-active-filter-when")).toBeNull();
    rerender(<HomeProducersGrid {...p} filters={{ ...p.filters, available_on: today }} />);
    fireEvent.click(screen.getByTestId("home-active-filter-when"));
    expect(p.onWhen).toHaveBeenCalledExactlyOnceWith("");
    expect(p.onClearChips).not.toHaveBeenCalled();
  });

  // The matrix of the second group: 0 / 1 / many by-arrangement businesses.
  it.each([
    ["none", [], []],
    ["one", [11], [11]],
    ["many", [8, 9, 10, 11], [8]],
    ["all", producers.map((_, i) => i), [0]],
  ])("«בתיאום מראש» heads the second group once (%s)", (_name, late, at) => {
    const list = producers.map((x, i) => ({ ...x, date_match: late.includes(i) ? "arrangement" : "day" }));
    render(<HomeProducersGrid {...props({ producers: list, visibleProducers: list, filters: { category: [], delivery_city: "", delivery_days: [], available_on: today } })} />);
    const headings = screen.queryAllByTestId("arrangement-heading");
    const cells = [...screen.getByTestId("home-producers-grid").children];
    expect(headings.map((heading) => cells.indexOf(heading))).toEqual(at);
  });
});

describe("MEH-2537 — chip taps are measured", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/");
    vi.mocked(trackEvent).mockClear();
  });

  it("handleToggleChip reports the axis, its new state and the surface", () => {
    const { result } = renderHook(() => useHomePage());
    act(() => result.current.handleToggleChip("verified", "row"));
    expect(trackEvent).toHaveBeenCalledWith("home_chip_toggle", { chip: "verified", active: true, source: "row" });
    // the sheet's switches pass the key alone
    act(() => result.current.handleToggleChip("verified"));
    expect(trackEvent).toHaveBeenCalledWith("home_chip_toggle", { chip: "verified", active: false, source: "sheet" });
  });

  it("service switches call the same sheet handler once", () => {
    const p = props({ filterSheetOpen: true });
    render(<HomeProducersGrid {...p} />);
    fireEvent.click(screen.getByTestId("chip-pickup_points"));
    expect(p.onToggleChip).toHaveBeenCalledExactlyOnceWith("pickup_points");
  });
});

describe("MEH-3080 — no choice twice: the entry row's dialog owns delivery and pickup", () => {
  // MEH-3080 22/12: city, search and «סינון» are the hero's one bar (HomeHero).
  it("the server's first frame holds no second row of controls in the list", () => {
    const html = renderToString(<HomeProducersGrid {...props()} />);
    expect(html).not.toContain('data-testid="home-filter-row"');
    expect(html).not.toContain('data-testid="home-filters-button"');
    expect(html).not.toContain('data-testid="home-location-control"');
  });

  it("with the hero's bar, «סינון» does not repeat «איסוף עצמי» or «משלוח»", () => {
    // Production always mounts the header, which connects the "/" chrome and
    // makes the page use the shared entry row (HomeHero → LocationModal).
    function HeaderStub() { useHeaderDiscoveryToolbar("/"); return null; }
    render(<><HeaderStub /><HomeProducersGrid {...props({ filterSheetOpen: true })} /></>);
    expect(screen.queryByTestId("home-filter-row")).toBeNull();
    expect(document.getElementById("filter-sheet-panel")).not.toBeNull();
    expect(screen.queryByTestId("chip-pickup_points")).toBeNull();
    expect(screen.queryByTestId("chip-has_delivery")).toBeNull();
  });
});

describe("MEH-2537 — the lg+ sheet opens toward the page, not off it", () => {
  // MEH-3080: «סינון» now sits at the row's start, right after the city
  // (one desktop row on every discovery page), so it opens from its START edge.
  it("home's sheet aligns to the trigger's START edge («סינון» sits right after the city)", () => {
    render(<HomeProducersGrid {...props({ filterSheetOpen: true })} />);
    const panel = document.getElementById("filter-sheet-panel");
    expect(panel.className).toContain("lg:start-0");
    expect(panel.className).not.toContain("lg:end-0");
  });
});

describe("home discovery controls do not clip at small widths", () => {
  it("does not make the compact action groups horizontally scrollable", () => {
    render(<HomeProducersGrid {...props()} />);
    expect(row()).toHaveClass("flex");
    expect(row()).not.toHaveClass("overflow-x-auto");
    expect(screen.queryByTestId("delivery-day-chip")).toBeNull();
  });
});
