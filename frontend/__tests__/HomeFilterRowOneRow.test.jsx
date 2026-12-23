import { useHeaderDiscoveryToolbar } from "@/lib/mobile-discovery-toolbar";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, renderHook, act, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { HomeProducersGrid } from "@/app/[locale]/home/HomeProducersGrid";
import { useHomePage } from "@/lib/use-home-page";
import { trackEvent } from "@/lib/analytics";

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
vi.mock("@/lib/use-catalog-snapshot", async () =>
  (await import("./helpers/catalog-snapshot")).catalogSnapshotMock);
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

// 15/12: delivery days moved from the generic «סינון» into the delivery panel
// behind the place pill (HomeDiscoverySeam, the preview's last word on it).
function openDeliveryPanel(p) {
  const view = render(<HomeProducersGrid {...p} filterSheetOpen={false} />);
  fireEvent.click(screen.getByTestId("home-location-city"));
  view.rerender(<HomeProducersGrid {...p} filterSheetOpen />);
  return view;
}

describe("the compact row keeps dates inside the delivery panel", () => {
  it("the row holds the place pill and «סינון» only; the day chip is not in the row", () => {
    render(<HomeProducersGrid {...props()} />);
    expect(row()).toContainElement(screen.getByTestId("home-filters-button"));
    expect(screen.queryByTestId("delivery-day-chip")).toBeNull();
    // the fallback place pill (no location slot passed) + «סינון»
    expect(within(row()).getAllByRole("button")).toHaveLength(2);
  });

  it("opens the day panel OUTSIDE the row (an in-row panel is clipped by the scroll rail)", () => {
    openDeliveryPanel(props({ cityActive: "חיפה" }));
    fireEvent.click(screen.getByTestId("delivery-day-chip"));
    const panel = screen.getByTestId("delivery-day-panel");
    expect(row().contains(panel)).toBe(false);
    // and it sits after the row, not above it
    expect(row().compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("a tap inside the moved panel picks the day and keeps the panel open", () => {
    const p = props({ cityActive: "חיפה" });
    openDeliveryPanel(p);
    fireEvent.click(screen.getByTestId("delivery-day-chip"));
    const pill = screen.getByTestId("delivery-day-pill-שישי");
    fireEvent.mouseDown(pill);
    fireEvent.click(pill);
    expect(p.onSelectDay).toHaveBeenCalledWith("שישי");
    expect(screen.queryByTestId("delivery-day-panel")).not.toBeNull();
  });

  it("uses the large touch target in the sheet after mount", () => {
    // The day chip appears once a place is set; before that the panel asks for the city.
    openDeliveryPanel(props({ cityActive: "חיפה" }));
    const day = screen.getByTestId("delivery-day-chip");
    expect(day).toHaveClass("min-h-touch");
    expect(screen.getByRole("dialog")).toContainElement(day);
  });

  it("many days: the value chip and its ✕ stay in the row; the panel still opens below it", () => {
    openDeliveryPanel(props({ cityActive: "חיפה", daysActive: ["שני", "רביעי", "שישי"] }));
    expect(screen.getByRole("dialog")).toContainElement(screen.getByTestId("delivery-day-chip"));
    expect(screen.getByRole("dialog")).toContainElement(screen.getByTestId("delivery-day-clear"));
    fireEvent.click(screen.getByTestId("delivery-day-chip"));
    expect(row().contains(screen.getByTestId("delivery-day-panel"))).toBe(false);
  });

  it("one day, closed: the value chip and its ✕ sit in the row, no panel", () => {
    openDeliveryPanel(props({ cityActive: "חיפה", daysActive: ["שישי"] }));
    expect(screen.getByRole("dialog")).toContainElement(screen.getByTestId("delivery-day-clear"));
    expect(screen.getByTestId("delivery-day-chip").textContent).toContain("שישי");
    expect(screen.queryByTestId("delivery-day-panel")).toBeNull();
  });

  it("one day, open: the panel opens below the row with that day pressed", () => {
    openDeliveryPanel(props({ cityActive: "חיפה", daysActive: ["שישי"] }));
    fireEvent.click(screen.getByTestId("delivery-day-chip"));
    expect(row().contains(screen.getByTestId("delivery-day-panel"))).toBe(false);
    expect(screen.getByTestId("delivery-day-pill-שישי").getAttribute("aria-pressed")).toBe("true");
  });

  it("a tap outside both the chip and the panel still closes it", () => {
    openDeliveryPanel(props({ cityActive: "חיפה" }));
    fireEvent.click(screen.getByTestId("delivery-day-chip"));
    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId("delivery-day-panel")).toBeNull();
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
