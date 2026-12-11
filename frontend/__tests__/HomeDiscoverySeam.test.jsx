import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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

// MEH-3080 (review of #6405): on a ?category= link the page is prerendered
// without the query and the category arrives after hydration. The tag row must
// not be a new box above the skeleton then (the shift MEH-3887 removed): the
// server HTML already holds it, hidden unless html[data-home-filter-tags]
// (set by the inline gate, HomeFilterGate.test.jsx), with a stand-in one tag
// tall, and the tags fill that same box.
describe("applied-filter row: its line is in the server HTML (no shift on hydration)", () => {
  const host = () => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    return el;
  };

  it("the server HTML (no filter known yet) holds the row, empty, with its stand-in", () => {
    const el = host();
    el.innerHTML = renderToString(<HomeProducersGrid {...baseProps} filters={noCategory} />);
    const row = el.querySelector("[data-home-tag-row]");
    expect(row).not.toBeNull();
    expect(row.hasAttribute("data-home-tag-row-empty")).toBe(true);
    expect(row.querySelector('[data-testid="home-tag-row-standin"]')).not.toBeNull();
    // No label over an empty set (5-state rule).
    expect(row.textContent).not.toContain("home.producers.filter_prefix");
    el.remove();
  });

  it("the stand-in is a tag's own box, so the held line is exactly one tag tall", () => {
    const { container, rerender } = render(<HomeProducersGrid {...baseProps} filters={noCategory} />);
    const standin = container.querySelector('[data-testid="home-tag-row-standin"]');
    expect(standin).toHaveAttribute("aria-hidden", "true");
    expect(standin.classList.contains("invisible")).toBe(true);
    const standinClasses = [...standin.classList].filter((c) => c !== "invisible").sort();
    rerender(<HomeProducersGrid {...baseProps} filters={withCategory} />);
    const [tag] = categoryTags();
    expect([...tag.classList].sort()).toEqual(standinClasses);
  });

  it("the category lands in the SAME row node, which drops its empty mark and the stand-in", () => {
    const { container, rerender } = render(<HomeProducersGrid {...baseProps} filters={noCategory} />);
    const before = container.querySelector("[data-home-tag-row]");
    rerender(<HomeProducersGrid {...baseProps} filters={withCategory} />);
    const after = container.querySelector("[data-home-tag-row]");
    expect(after).toBe(before);
    expect(after.hasAttribute("data-home-tag-row-empty")).toBe(false);
    expect(container.querySelector('[data-testid="home-tag-row-standin"]')).toBeNull();
    expect(after).toContainElement(categoryTags()[0]);
  });

  it("globals.css hides the empty row, except under html[data-home-filter-tags]", () => {
    const css = readFileSync(resolve(__dirname, "../app/globals.css"), "utf8").replace(/\s+/g, " ");
    expect(css).toContain("[data-home-tag-row][data-home-tag-row-empty] { display: none; }");
    expect(css).toContain(
      "html[data-home-filter-tags] [data-home-tag-row][data-home-tag-row-empty] { display: flex; }",
    );
  });
});
