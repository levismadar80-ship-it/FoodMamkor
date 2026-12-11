import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { HomeProducersGrid } from "@/app/[locale]/home/HomeProducersGrid";

// MEH-1174 — homepage discovery seam:
//  A) (removed in MEH-2394 with the coach-mark tour)
//  B) heading is dynamic — default vs "בתי עסק · {name}" when a category is active
//  C) MEH-3080 (11/12): home has no category chip row (the ten tiles above the
//     grid are its one category list). A category from the URL is marked by a
//     removable "× {name}" tag in the applied-filters row, one per category.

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
  categories: [
    { id: 3, name: "חלב וגבינות", slug: "dairy" },
    { id: 4, name: "לחמים ואפייה", slug: "bread" },
    { id: 5, name: "עוגות וקינוחים", slug: "cakes-desserts" },
  ],
  showNewUserHint: false,
  fridayMode: false,
  onChipNavigate: () => {},
  onClearCategory: () => {},
  onRemoveCategory: () => {},
  onLoadMore: () => {},
};

const noCategory = { category: [], delivery_city: "", has_delivery: false };
const withCategory = { category: ["3"], delivery_city: "", has_delivery: false };
const severalCategories = { category: ["3", "4", "5"], delivery_city: "", has_delivery: false };
const categoryTags = () => screen.queryAllByTestId("home-active-category");

describe("HomeProducersGrid discovery seam (MEH-1174)", () => {
  it("B — default heading when no category is active", () => {
    render(<HomeProducersGrid {...baseProps} filters={noCategory} />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
      "home.producers.heading",
    );
    expect(screen.queryByText(/heading_category/)).not.toBeInTheDocument();
  });

  it("B — one category id (a link) → the heading names that category", () => {
    render(<HomeProducersGrid {...baseProps} filters={withCategory} />);
    const heading = screen.getByRole("heading", { level: 2 });
    expect(heading).toHaveTextContent("home.producers.heading_category");
    expect(heading).toHaveTextContent("חלב וגבינות");
  });

  it("B — several category ids (an old department link) → the default heading", () => {
    render(<HomeProducersGrid {...baseProps} filters={severalCategories} />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("home.producers.heading");
    expect(screen.queryByText(/heading_category/)).not.toBeInTheDocument();
  });

  it("C — MEH-3080: no category chip row on home", () => {
    render(<HomeProducersGrid {...baseProps} filters={withCategory} />);
    expect(screen.queryByTestId("home-category-row")).not.toBeInTheDocument();
    expect(screen.queryByText("producers.filters.category_all")).not.toBeInTheDocument();
  });

  it("C — no category → no category tag and no applied-filters row", () => {
    render(<HomeProducersGrid {...baseProps} filters={noCategory} />);
    expect(categoryTags()).toHaveLength(0);
    // A REGEX, not the exact string: the name carries the category, so an
    // exact-match query for the bare key could never match anything.
    expect(
      screen.queryByRole("button", { name: /home\.producers\.clear_filter/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("home.producers.filter_prefix")).not.toBeInTheDocument();
  });

  it("C — one category → one tag naming it; its ✕ hands that id", () => {
    const onRemoveCategory = vi.fn();
    render(<HomeProducersGrid {...baseProps} filters={withCategory} onRemoveCategory={onRemoveCategory} />);
    expect(screen.getByText("home.producers.filter_prefix")).toBeInTheDocument();
    const [tag] = categoryTags();
    expect(categoryTags()).toHaveLength(1);
    expect(tag).toHaveAccessibleName("home.producers.clear_filter חלב וגבינות");
    fireEvent.click(tag);
    expect(onRemoveCategory).toHaveBeenCalledWith("3");
  });

  it("C — several categories → one tag each; a ✕ drops only its own id", () => {
    const onRemoveCategory = vi.fn();
    render(<HomeProducersGrid {...baseProps} filters={severalCategories} onRemoveCategory={onRemoveCategory} />);
    const tags = categoryTags();
    expect(tags.map((b) => b.textContent.replace("×", ""))).toEqual([
      "חלב וגבינות",
      "לחמים ואפייה",
      "עוגות וקינוחים",
    ]);
    fireEvent.click(tags[1]);
    expect(onRemoveCategory).toHaveBeenLastCalledWith("4");
  });

  it("C — an id the categories list does not know gets no tag (no empty pill)", () => {
    render(<HomeProducersGrid {...baseProps} filters={{ ...noCategory, category: ["999"] }} />);
    expect(categoryTags()).toHaveLength(0);
  });
});
