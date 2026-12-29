import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { LOAD_MORE_CAP } from "@/lib/use-home-page";
import { HomeProducersGrid } from "@/app/[locale]/home/HomeProducersGrid";
import HomeFilterPanel from "@/app/[locale]/home/HomeFilterPanel";
import { showReal } from "./helpers/real-dynamic";

// MEH-1174 — homepage discovery seam:
//  A) (removed in MEH-2394 with the coach-mark tour)
//  B) the heading stays put; the lit tile names the category (Sapir 11/12)
//  C) Sapir 11/12: the category is picked and cleared on the photo tiles at
//     the top of the section (the sticky chips show only once they scroll
//     away). The lit tile is the mark; no "× {name}" tag in the applied row.

// The panel's code loads when it is opened; here it is there at once.
vi.mock("next/dynamic", async () => ({ default: (await import("./helpers/real-dynamic")).realDynamic() }));
vi.mock("@/components/ui/window-chunk", () => ({ windowChunk: (load) => load, WindowLoading: () => null }));
showReal({ HomeFilterPanel });
vi.mock("next-intl", () => ({
  useLocale: () => "he",
  // `has` → false: a category is named by its DB name here (lib/category-label.js).
  useTranslations: () => Object.assign((k, v) => (v ? `${k}:${JSON.stringify(v)}` : k), { has: () => false }),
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
// MEH-3080: a thin stand-in that keeps what the row is asked to show — one
// button per chip, pressed when lit — so the tests read the real chip set.
vi.mock("@/components/ChipScrollRow", async () => {
  const { default: Pressable } = await import("@/components/ui/Pressable");
  return {
    default: ({ chips, activeKeys, onChipClick }) => (
      <div data-testid="chip-row">
        {chips.map((c) => (
          <Pressable key={c.key} data-key={c.key} aria-pressed={activeKeys.has(c.key)} onClick={() => onChipClick(c.key)}>
            {`chip:${c.label}`}
          </Pressable>
        ))}
      </div>
    ),
  };
});
// MEH-1774: this suite pulls use-home-page transitively (HomeProducersGrid
// imports LOAD_MORE_CAP from it), and that module now imports the locale-aware
// router. Stub it so next-intl's ESM createNavigation never loads under vitest.
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, prefetch, ...p }) => <a href={typeof href === "string" ? href : href?.pathname} {...p}>{children}</a>,  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const { scrollState } = vi.hoisted(() => ({ scrollState: { past: false, end: false, call: 0, options: [] } }));
// HomeProducersGrid asks twice per render, tiles first, then the end of the
// results; both pass `clearance` since the rail takes over at the captions.
vi.mock("@/lib/use-scrolled-past", () => ({ useScrolledPast: (_height, options) => {
  scrollState.options[scrollState.call % 2] = options;
  return [() => {}, scrollState.call++ % 2 ? scrollState.end : scrollState.past];
} }));

const baseProps = {
  producers: [{ id: 1 }],
  producersLoading: false,
  visibleProducers: [{ id: 1 }],
  hasMore: false,
  visibleCount: 8,
  chips: {},
  // Two departments (lib/map-chips.js CATEGORY_CHIPS): dairy, and bread with
  // two DB categories in one chip.
  categories: [
    { id: 3, name: "חלב וגבינות", slug: "dairy" },
    { id: 4, name: "לחמים ואפייה", slug: "bread" },
    { id: 5, name: "עוגות וקינוחים", slug: "cakes-desserts" },
  ],
  showNewUserHint: false,
  fridayMode: false,
  onChipNavigate: () => {},
  onClearCategory: () => {},
  onLoadMore: () => {},
};

const noCategory = { category: [], delivery_city: "", has_delivery: false };
const withCategory = { category: ["3"], delivery_city: "", has_delivery: false };
const twoGroups = { category: ["3", "4", "5"], delivery_city: "", has_delivery: false };
const litChips = () =>
  screen.getAllByTestId("home-category-card").filter((tile) => tile.getAttribute("data-category-active") === "true").map((tile) => tile.textContent);

describe("HomeProducersGrid discovery seam (MEH-1174)", () => {
  it("B — default heading when no category is active", () => {
    render(<HomeProducersGrid {...baseProps} filters={noCategory} />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
      "home.producers.heading",
    );
    expect(screen.queryByText(/heading_category/)).not.toBeInTheDocument();
  });

  // Sapir 12/12: the heading is not shown on screen, in either variant; it
  // stays an h2 for screen readers, and the map link is the row's only
  // visible item.
  it.each([
    ["no category", noCategory],
    ["one category", withCategory],
  ])("the h2 is screen-reader only (%s); the map link is not", (_label, filters) => {
    render(<HomeProducersGrid {...baseProps} filters={filters} />);
    expect(screen.getByRole("heading", { level: 2 }).className.split(/\s+/)).toContain("sr-only");
    expect(screen.getByTestId("home-map-link").className).not.toMatch(/(^|\s)sr-only(\s|$)/);
  });

  it("desktop gets the floating map only; a phone has the map in the line above the list", () => {
    render(<HomeProducersGrid {...baseProps} filters={noCategory} />);
    // Sapir 15/12 (decision card): from md up the map floats at the bottom
    // centre, as on /producers; no toolbar row holds a lone «מפה» pill.
    expect(screen.getByTestId("home-results-toolbar")).toHaveClass("md:hidden");
    expect(within(screen.getByTestId("home-results-toolbar")).getByTestId("list-view-map")).toHaveAttribute("href", "/map");
    expect(screen.getByTestId("home-map-link")).toHaveAttribute("data-floating-map");
    expect(screen.getByTestId("home-map-link")).toHaveClass("hidden", "md:inline-flex");
    expect(screen.getByTestId("home-map-link")).toHaveAttribute("href", "/map");
    expect(screen.queryByTestId("home-map-link-phone")).toBeNull();
    // Sapir 15/12: the shelf
    // ends with «כל הקטגוריות» instead of a row of two pills.
    expect(screen.queryByTestId("home-map-link-inline")).toBeNull();
    expect(screen.queryByTestId("home-category-actions")).toBeNull();
    expect(screen.getByTestId("home-filter-bar")).toHaveClass("sticky");
    expect(screen.getByTestId("home-category-row")).toHaveAttribute("inert");
  });

  it("does not transfer a location the map cannot reproduce", () => {
    render(<HomeProducersGrid {...baseProps} filters={withCategory} geoActive />);
    const href = new URL(screen.getByTestId("home-map-link").getAttribute("href"), "https://fixture.invalid");
    expect(href.pathname).toBe("/map");
    expect(href.searchParams.has("city")).toBe(false);
    expect(href.searchParams.has("lat")).toBe(false);
  });

  it("keeps compact categories only between the photo tiles and the end of results", () => {
    const onCategorySelect = vi.fn();
    const view = <HomeProducersGrid {...baseProps} filters={withCategory} onCategorySelect={onCategorySelect} />;
    const { rerender } = render(view);
    expect(screen.getByTestId("home-category-row")).toHaveAttribute("inert");
    const originalBar = screen.getByTestId("home-category-row");
    const stickyHost = screen.getByTestId("home-category-sticky");
    expect(stickyHost).toHaveClass("sticky", "h-0");
    // Pinned on a computer too (Sapir 26/12), so no width may switch it off.
    expect(stickyHost.className).not.toMatch(/lg:hidden|max-lg:sticky/);
    // The rail takes over while the photo captions still fill its height, in
    // the same place: no scroll with no categories, no pop over the first card.
    // The tiles' watcher and the end-of-results watcher clear the same rail.
    expect(scrollState.options[0]).toHaveProperty("clearance");
    expect(scrollState.options[0].clearance).toBe(scrollState.options[1].clearance);
    expect(stickyHost.className).toContain("var(--home-rail-height");
    expect(originalBar).toHaveClass("bottom-0");
    try {
      scrollState.past = true;
      rerender(<HomeProducersGrid {...view.props} />);
      const bar = screen.getByTestId("home-category-row");
      expect(bar).toBe(originalBar);
      expect(bar).not.toHaveAttribute("inert");
      expect(bar).toHaveAttribute("data-shown", "true");
      const chip = (key) => within(bar).getAllByRole("button").find((b) => b.dataset.key === key);
      const dairy = chip("dairy");
      expect(dairy).toHaveAttribute("aria-pressed", "true");
      fireEvent.click(chip("bread"));
      expect(onCategorySelect).toHaveBeenCalledWith(["3", "4", "5"]);
      scrollState.end = true;
      rerender(<HomeProducersGrid {...view.props} />);
      expect(bar).toHaveAttribute("inert");
      expect(bar).toHaveAttribute("data-shown", "false");
      scrollState.end = false;
      rerender(<HomeProducersGrid {...view.props} />);
      expect(bar).not.toHaveAttribute("inert");
      expect(bar).toHaveAttribute("data-shown", "true");
    } finally {
      scrollState.past = false;
      scrollState.end = false;
    }
  });

  // The compact row lists the photo shelf's categories in the shelf's order. It
  // leads with «הכול», as the same row on /producers (Sapir 28/12); the shelf
  // ends with «כל הקטגוריות», which opens them all.
  it.each([
    ["no category", noCategory],
    ["one category", withCategory],
  ])("the compact chips lead with the reset, then keep the photo shelf's order (%s)", (_label, filters) => {
    render(<HomeProducersGrid {...baseProps} filters={filters} />);
    const names = (root) => within(root).getAllByRole("button", { hidden: true }).map((b) => b.textContent.replace(/^chip:/, "")); // the row is a stub here
    const shelf = screen.getByTestId("home-category-shelf");
    // eslint-disable-next-line testing-library/no-node-access -- tiles are links and buttons; only the DOM has the two in one order
    const photos = [...shelf.children].map((tile) => tile.textContent);
    const chips = names(screen.getByTestId("home-category-row"));
    expect(photos.length).toBeGreaterThan(2);
    expect(photos.at(-1)).toBe("producers.filters.category_all");
    expect(chips).toEqual(["producers.filters.category_all_short", ...photos.slice(0, -1)]);
  });

  it("keeps delivery out of the generic filter panel and opens a direct delivery panel", () => {
    const props = { ...baseProps, filters: noCategory, onToggleFilterSheet: vi.fn(), cityActive: "חיפה" };
    const { rerender } = render(<HomeProducersGrid {...props} filterSheetOpen={false} />);
    fireEvent.click(screen.getByTestId("home-filters-button"));
    rerender(<HomeProducersGrid {...props} filterSheetOpen />);
    expect(screen.queryByTestId("home-sheet-day")).not.toBeInTheDocument();
    rerender(<HomeProducersGrid {...props} filterSheetOpen={false} />);
    fireEvent.click(screen.getByTestId("home-location-city"));
    rerender(<HomeProducersGrid {...props} filterSheetOpen />);
    expect(screen.getByRole("dialog")).toHaveAccessibleName("home.location.delivery_panel_title");
    // MEH-4074: the place panel asks only the place; «מתי?» is in «סינון».
    expect(screen.queryByTestId("order-date")).not.toBeInTheDocument();
    expect(screen.queryByTestId("delivery-day-chip")).not.toBeInTheDocument();
  });

  it("offers the scoped map with the selected city, category and weekday", () => {
    const selected = { ...baseProps, filters: withCategory, cityActive: "חיפה" };
    const { rerender } = render(<HomeProducersGrid {...selected} />);
    const link = screen.getByTestId("home-map-link");
    const q = new URL(link.getAttribute("href"), "https://local.example").searchParams;
    expect(q.get("city")).toBe("חיפה");
    expect(q.get("city_intent")).toBe("delivery");
    expect(q.getAll("category_group")).toContain("dairy");
    expect(link).toHaveAccessibleName("nav.map");
    expect(link).toHaveAccessibleDescription("home.producers.scoped_map_link");
    expect(link).toHaveTextContent("nav.map");
    rerender(<HomeProducersGrid {...selected} daysActive={["שישי"]} />);
    expect(link).toHaveAccessibleName("nav.map");
    expect(link).toHaveAccessibleDescription("home.producers.scoped_map_link");
    expect(link).toHaveTextContent("nav.map");
    expect(new URL(link.getAttribute("href"), "https://local.example").searchParams.getAll("delivery_days")).toEqual(["שישי"]);
  });

  it("puts useful controls before photos; the map floats outside the results toolbar", () => {
    render(<HomeProducersGrid {...baseProps} filters={noCategory} />);
    const filter = screen.getByTestId("home-filter-row");
    expect(within(filter).getAllByRole("button")).toHaveLength(2);
    const photos = screen.getByTestId("home-category-grid");
    const toolbar = screen.getByTestId("home-results-toolbar");
    expect(filter.compareDocumentPosition(photos) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(photos.compareDocumentPosition(toolbar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(toolbar).not.toContainElement(screen.getByTestId("home-map-link"));
  });

  // Sapir 11/12: the heading no longer names the category (it broke onto two
  // lines on a phone); the lit tile is the mark. One id, a multi-id group and
  // two groups all keep the default heading, with the right tiles lit.
  for (const [name, category, lit] of [
    ["one category id (an old link)", ["3"], 1],
    ["one lit group of several ids", ["4", "5"], 1],
    ["two lit groups", ["3", "4", "5"], 2],
  ]) {
    it(`B — ${name} → the default heading, ${lit} lit tile(s)`, () => {
      render(<HomeProducersGrid {...baseProps} filters={{ ...noCategory, category }} />);
      expect(litChips()).toHaveLength(lit);
      expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("home.producers.heading");
      expect(screen.queryByText(/heading_category/)).not.toBeInTheDocument();
    });
  }

  it("category photos link to all members of the selected group and keep the active delivery scope", () => {
    const onCategorySelect = vi.fn();
    // An unlit tile is the link (a lit one is the button that clears it, C).
    render(<HomeProducersGrid {...baseProps} filters={withCategory}
      cityActive="חיפה" daysActive={["שישי"]} chips={{ site_orders: true }} onCategorySelect={onCategorySelect} />);
    const tiles = screen.getAllByTestId("home-category-card");
    expect(tiles.map((tile) => tile.dataset.key)).toEqual(["dairy", "bread"]);
    const href = new URL(tiles[1].getAttribute("href"), "https://fixture.invalid");
    expect(href.pathname).toBe("/producers");
    expect(href.searchParams.getAll("category")).toEqual(["4", "5"]);
    expect(href.searchParams.get("city")).toBe("חיפה");
    expect(href.searchParams.getAll("delivery_days")).toEqual(["שישי"]);
    expect(href.searchParams.get("site_orders")).toBe("1");
    expect(onCategorySelect).not.toHaveBeenCalled();
  });

  const tiles2 = () => screen.getAllByTestId("home-category-card");

  it("C — a home ?category= URL lights its tiles; a lit tile is a pressed button that clears its group, and no chip row is added", () => {
    const onCategorySelect = vi.fn();
    render(<HomeProducersGrid {...baseProps} filters={twoGroups} onCategorySelect={onCategorySelect} />);
    // 13/12: a chip row shown for an old ?category= link moved the desktop
    // page 56px after hydration (CLS 0.134); the lit tile clears it instead.
    // The phone's sticky category rail (preview, 15/12) is the one row here:
    // hidden at load and inside an h-0 wrapper, so it moves nothing.
    const rail = screen.getByTestId("home-category-row");
    expect(rail).toHaveAttribute("data-shown", "false");
    expect(rail.parentElement.className).toMatch(/(^|\s)h-0(\s|$)/);
    const lit = tiles2().filter((t) => t.dataset.active === "true");
    expect(lit).toHaveLength(2);
    for (const t of lit) {
      expect(t.tagName).toBe("BUTTON");
      expect(t.getAttribute("aria-pressed")).toBe("true");
    }
    const bread = lit.find((t) => t.dataset.key === "bread");
    fireEvent.click(bread);
    expect(onCategorySelect).toHaveBeenLastCalledWith(["3"]);
  });

  it("C — an active category has no second mark in the applied-filters row", () => {
    render(<HomeProducersGrid {...baseProps} filters={withCategory} />);
    expect(
      screen.queryByRole("button", { name: /home\.producers\.clear_filter/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("home.producers.filter_prefix")).not.toBeInTheDocument();
  });

  it("C — no category → no removable category tag", () => {
    render(<HomeProducersGrid {...baseProps} filters={noCategory} />);
    // A REGEX, not the exact string. With the name now carrying the category,
    // an exact-match query for the bare key can never match anything — so this
    // negative would have passed whether or not a stray tag rendered, which is
    // the "guard that consults its own subject" shape .claude/rules/testing.md
    // warns about. The regex still catches any clear-filter button.
    expect(
      screen.queryByRole("button", { name: /home\.producers\.clear_filter/ }),
    ).not.toBeInTheDocument();
  });
});

it("passes the active home selection to the full list without copying a device location", () => {
  render(<HomeProducersGrid {...baseProps} hasMore visibleCount={LOAD_MORE_CAP}
    filters={withCategory} cityActive="חיפה" daysActive={["שישי"]} chips={{ has_delivery: true, pickup_points: true }} />);
  const href = screen.getByTestId("home-full-results-link").getAttribute("href");
  const url = new URL(href, "https://local.example");
  expect(url.pathname).toBe("/producers");
  expect(url.searchParams.get("has_delivery")).toBe("1");
  expect(url.searchParams.get("pickup_points")).toBe("1");
  expect(url.searchParams.get("city")).toBe("חיפה");
  expect(url.searchParams.get("delivery_days")).toBe("שישי");
  expect(url.searchParams.getAll("category")).toEqual(["3"]);
  expect(url.searchParams.has("lat")).toBe(false);
});

// MEH-4615 + MEH-3080: one «כל הקטגוריות» on home, beside the category row and
// only with it. A merge once left a second one, a bare link above the filters.
describe("HomeProducersGrid «כל הקטגוריות» (MEH-4615, MEH-3080)", () => {
  it("is drawn exactly once when the category row has tiles", () => {
    render(<HomeProducersGrid {...baseProps} filters={noCategory} />);
    expect(screen.getByTestId("home-category-grid")).toBeInTheDocument();
    expect(screen.getAllByText("producers.filters.category_all")).toHaveLength(1);
  });

  it("is not drawn when there is no category row (no categories)", () => {
    render(<HomeProducersGrid {...baseProps} categories={[]} filters={noCategory} />);
    expect(screen.queryByTestId("home-category-grid")).not.toBeInTheDocument();
    expect(screen.queryByText("producers.filters.category_all")).not.toBeInTheDocument();
  });
});
