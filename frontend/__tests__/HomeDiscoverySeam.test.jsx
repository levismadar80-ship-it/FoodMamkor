import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { HomeProducersGrid } from "@/app/[locale]/home/HomeProducersGrid";

// MEH-1174 — homepage discovery seam:
//  A) (removed in MEH-2394 with the coach-mark tour)
//  B) the heading stays put (Sapir 11/12)
//  C) MEH-3080 (Sapir 12/12): the photo tiles at the top of the section OPEN
//     the category page; the in-place filter is picked and cleared on the
//     sticky chips, which show once the tiles scroll away, and at once while a
//     category is active. The lit chip is the mark; no "× {name}" tag.

vi.mock("next-intl", () => ({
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
vi.mock("@/components/ChipScrollRow", () => ({
  default: ({ chips, activeKeys, onChipClick }) => (
    <div data-testid="chip-row">
      {chips.map((c) => (
        <button key={c.key} type="button" aria-pressed={activeKeys.has(c.key)} onClick={() => onChipClick(c.key)}>
          {`chip:${c.label}`}
        </button>
      ))}
    </div>
  ),
}));
// MEH-1774: this suite pulls use-home-page transitively (HomeProducersGrid
// imports LOAD_MORE_CAP from it), and that module now imports the locale-aware
// router. Stub it so next-intl's ESM createNavigation never loads under vitest.
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, prefetch, ...p }) => <a href={typeof href === "string" ? href : href?.pathname} {...p}>{children}</a>,  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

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
  screen.getAllByRole("button", { pressed: true }).map((b) => b.textContent);

describe("HomeProducersGrid discovery seam (MEH-1174)", () => {
  it("B — default heading when no category is active", () => {
    render(<HomeProducersGrid {...baseProps} filters={noCategory} />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
      "home.producers.heading",
    );
    expect(screen.queryByText(/heading_category/)).not.toBeInTheDocument();
  });

  // Sapir 11/12: the heading no longer names the category (it broke onto two
  // lines on a phone). One id, a multi-id group and two groups all keep the
  // default heading; the lit marks are the bar's chips (MEH-3080, 12/12), which
  // show while a category is active even with the tiles on screen.
  for (const [name, category, lit] of [
    ["one category id (an old link)", ["3"], 1],
    ["one lit group of several ids", ["4", "5"], 1],
    ["two lit groups", ["3", "4", "5"], 2],
  ]) {
    it(`B — ${name} → the default heading, ${lit} lit chip(s)`, () => {
      render(<HomeProducersGrid {...baseProps} filters={{ ...noCategory, category }} />);
      expect(litChips()).toHaveLength(lit);
      for (const label of litChips()) expect(label).toMatch(/^chip:/);
      expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("home.producers.heading");
      expect(screen.queryByText(/heading_category/)).not.toBeInTheDocument();
    });
  }

  it("C — tiles are links to the category page, not filters (Sapir 12/12)", () => {
    const onCategorySelect = vi.fn();
    render(<HomeProducersGrid {...baseProps} filters={noCategory} onCategorySelect={onCategorySelect} />);
    // No category active and no IntersectionObserver here: the chip row waits.
    expect(screen.queryByRole("button", { name: /^chip:/ })).not.toBeInTheDocument();
    const tiles = screen.getAllByTestId("home-category-card");
    expect(tiles.map((t) => t.dataset.key)).toEqual(["dairy", "bread"]);
    // No server counts → the always-200 list form; bread carries both ids.
    expect(tiles.map((t) => t.getAttribute("href"))).toEqual([
      "/producers?category=3",
      "/producers?category=4&category=5",
    ]);
    fireEvent.click(tiles[1]);
    expect(onCategorySelect).not.toHaveBeenCalled();
    expect(screen.queryAllByRole("button", { pressed: true })).toHaveLength(0);
  });

  it("C — the server's counts give a tile its clean page; under 5 keeps the list form", () => {
    render(
      <HomeProducersGrid
        {...baseProps}
        filters={noCategory}
        initialChipGate={{ counts: {}, complete: true, categoryCounts: { 3: 6, 4: 2, 5: 0 } }}
      />,
    );
    const tiles = screen.getAllByTestId("home-category-card");
    // dairy: 6 → /producers/dairy. bread: only id 4 has businesses in the whole
    // catalog, and 2 < 5 → that one category's list.
    expect(tiles.map((t) => t.getAttribute("href"))).toEqual(["/producers/dairy", "/producers?category=4"]);
  });

  it("C — with a category active, its chip is lit in the bar and a tap hands the selection", () => {
    const onCategorySelect = vi.fn();
    render(<HomeProducersGrid {...baseProps} filters={twoGroups} onCategorySelect={onCategorySelect} />);
    expect(screen.getByTestId("home-category-row")).toBeInTheDocument();
    // lg+ shows it too while a category is active (the tiles cannot clear it).
    expect(screen.getByTestId("home-category-row").className).not.toMatch(/lg:hidden/);
    // Tapping the lit bread chip drops only its ids.
    // Lit in row order: dairy, then bread.
    fireEvent.click(screen.getAllByRole("button", { pressed: true })[1]);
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
