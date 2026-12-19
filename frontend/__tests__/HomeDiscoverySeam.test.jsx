import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { HomeProducersGrid } from "@/app/[locale]/home/HomeProducersGrid";

// MEH-1174 — homepage discovery seam:
//  A) (removed in MEH-2394 with the coach-mark tour)
//  B) the heading stays put; the lit tile names the category (Sapir 11/12)
//  C) Sapir 11/12: the category is picked and cleared on the photo tiles at
//     the top of the section (the sticky chips show only once they scroll
//     away). The lit tile is the mark; no "× {name}" tag in the applied row.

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

  it("C — a tile opens its category page with the whole group (ADR-046 row 5, 13/12)", () => {
    const onCategorySelect = vi.fn();
    render(<HomeProducersGrid {...baseProps} filters={noCategory} onCategorySelect={onCategorySelect} />);
    // No category active: the chip row waits until the tiles scroll away (no
    // IntersectionObserver here, so it never shows).
    expect(screen.queryByRole("button", { name: /^chip:/ })).not.toBeInTheDocument();
    const tiles = () => screen.getAllByTestId("home-category-card");
    expect(tiles().map((t) => t.dataset.key)).toEqual(["dairy", "bread"]);
    // The bread tile carries both of its categories, as a link, not a filter.
    const href = new URL(tiles()[1].getAttribute("href"), "https://x");
    expect(href.pathname).toMatch(/\/producers$/);
    expect(href.searchParams.getAll("category")).toEqual(["4", "5"]);
    fireEvent.click(tiles()[1]);
    expect(onCategorySelect).not.toHaveBeenCalled();
  });

  const tiles2 = () => screen.getAllByTestId("home-category-card");

  it("C — a home ?category= URL lights its tiles; a lit tile is a pressed button that clears its group, and no chip row is added", () => {
    const onCategorySelect = vi.fn();
    render(<HomeProducersGrid {...baseProps} filters={twoGroups} onCategorySelect={onCategorySelect} />);
    // 13/12: a chip row shown for an old ?category= link moved the desktop
    // page 56px after hydration (CLS 0.134); the lit tile clears it instead.
    expect(screen.queryByTestId("home-category-row")).not.toBeInTheDocument();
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

// MEH-4615: «כל הקטגוריות» sits beside the category row, and only with it.
describe("HomeProducersGrid «כל הקטגוריות» link (MEH-4615)", () => {
  it("links to /categories when the category row has tiles", () => {
    render(<HomeProducersGrid {...baseProps} filters={noCategory} />);
    expect(screen.getByTestId("home-category-grid")).toBeInTheDocument();
    expect(screen.getByTestId("home-all-categories-link")).toHaveAttribute("href", "/categories");
  });

  it("is not drawn when there is no category row (no categories)", () => {
    render(<HomeProducersGrid {...baseProps} categories={[]} filters={noCategory} />);
    expect(screen.queryByTestId("home-category-grid")).not.toBeInTheDocument();
    expect(screen.queryByTestId("home-all-categories-link")).not.toBeInTheDocument();
  });
});
