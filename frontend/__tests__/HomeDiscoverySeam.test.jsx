import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { HomeProducersGrid } from "@/app/[locale]/home/HomeProducersGrid";

// MEH-1174 — homepage discovery seam:
//  A) (removed in MEH-2394 with the coach-mark tour)
//  B) heading is dynamic — default vs "בתי עסק · {name}" when a category is active
//  C) MEH-3080: the category is picked and cleared on the sticky chip row (the
//     /producers row). Its lit chip is the mark; the old "× {name}" tag in the
//     applied-filters row is gone, as on /producers.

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

  it("B — one category id (an old link) → the heading names that category", () => {
    render(<HomeProducersGrid {...baseProps} filters={withCategory} />);
    expect(litChips()).toHaveLength(1);
    const heading = screen.getByRole("heading", { level: 2 });
    expect(heading).toHaveTextContent("home.producers.heading_category");
    expect(heading).toHaveTextContent("חלב וגבינות");
  });

  it("B — one lit chip of several ids → the heading names the chip", () => {
    render(<HomeProducersGrid {...baseProps} filters={{ ...noCategory, category: ["4", "5"] }} />);
    const lit = litChips();
    expect(lit).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
      `home.producers.heading_category:${JSON.stringify({ name: lit[0].replace("chip:", "") })}`,
    );
  });

  it("B — two lit chips → the default heading, not one of the two names", () => {
    render(<HomeProducersGrid {...baseProps} filters={twoGroups} />);
    expect(litChips()).toHaveLength(2);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("home.producers.heading");
    expect(screen.queryByText(/heading_category/)).not.toBeInTheDocument();
  });

  it("C — a chip tap hands the whole group; «הכל» clears; a lit chip drops its group", () => {
    const onCategorySelect = vi.fn();
    const { rerender } = render(
      <HomeProducersGrid {...baseProps} filters={noCategory} onCategorySelect={onCategorySelect} />,
    );
    // 0 selected: «הכל» + the two groups, nothing lit.
    const chips = screen.getAllByRole("button", { name: /^chip:/ });
    expect(chips).toHaveLength(3);
    expect(screen.queryAllByRole("button", { pressed: true })).toHaveLength(0);
    // The bread chip carries both of its categories.
    const bread = chips.find((b) => !b.textContent.includes("category_all") && b !== chips[1]);
    fireEvent.click(bread);
    expect(onCategorySelect).toHaveBeenLastCalledWith(["4", "5"]);
    // Many selected: tapping the lit bread chip drops only its ids.
    rerender(<HomeProducersGrid {...baseProps} filters={twoGroups} onCategorySelect={onCategorySelect} />);
    fireEvent.click(screen.getAllByRole("button", { name: /^chip:/ })[2]);
    expect(onCategorySelect).toHaveBeenLastCalledWith(["3"]);
    fireEvent.click(screen.getAllByRole("button", { name: /^chip:/ })[0]);
    expect(onCategorySelect).toHaveBeenLastCalledWith([]);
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
