import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import CategorySelector from "@/components/CategorySelector";

// MEH-830: characterization tests for the S7 CategorySelector (MEH-203 rebuild).
// It is part of the /register/producer critical flow (testing.md rule 5) and
// shipped without coverage. These tests pin CURRENT behavior: popular-6 rest
// state, select → onChange(id), dim-not-hide search filter, no-match CTA, and
// the show-more expansion. Data contract = props categories / selectedIds /
// onChange(id) / onRequestCategory (CategorySelector.jsx:42).

// next-intl: return the key path (fall-through) — assertions key off category
// NAMES (data), not i18n strings. t(key, params) ignores params.
vi.mock("next-intl", () => ({
  useTranslations: (scope) => {
    const t = (key) => (scope ? `${scope}.${key}` : key);
    t.has = () => false; // MEH-3076: categoryLabel falls back to the DB name
    return t;
  },
}));

vi.mock("@phosphor-icons/react", () => {
  const Stub = (props) => <span data-testid="icon" {...props} />;
  return { ArrowLeft: Stub, ArrowRight: Stub, Check: Stub, Leaf: Stub, MagnifyingGlass: Stub, CaretDown: Stub, CaretUp: Stub };
});

// MEH-683 #4: CATEGORY_ICONS re-keyed by canonical DB name (was english slug),
// and EVERY card resolves its glyph (not just popular-6). Mock every real
// category name below; "תבלינים" (a truncated test fixture, not a canonical
// seed name) is intentionally absent → it exercises the Leaf fallback path.
// MEH-1453: CategorySelector now imports CATEGORY_ICONS from the category
// registry, so mock the registry directly (was @/components/CategoryIcons).
// MEH-2163: CategorySelector now calls the registry's total lookup instead of
// indexing CATEGORY_ICONS itself, so this factory has to carry it — a partial
// vi.mock throws on any export the component imports. The stub mirrors the real
// contract (Object.hasOwn + a fallback component) so the "תבלינים" card below
// still exercises the fallback path, now via `isFallback` rather than a null
// glyph. The REAL resolver is covered by SeedCategoryRegistryDrift.test.js.
vi.mock("@/lib/category-registry", () => {
  const Glyph = (props) => <span data-testid="glyph" {...props} />;
  const Fallback = (props) => <span data-testid="glyph-fallback" {...props} />;
  const CATEGORY_ICONS = {
    "חלב וגבינות": Glyph,
    "לחמים ואפייה": Glyph,
    "בשר": Glyph,
    "שמנים": Glyph,
    "ירקות": Glyph,
    "סבונים טבעיים": Glyph,
    "דבש": Glyph,
  };
  return {
    CATEGORY_ICONS,
    CATEGORY_GLYPH_FALLBACK: Fallback,
    categoryGlyphKey: (c) => (typeof c === "string" ? c : (c?.name ?? "")),
    resolveCategoryGlyph: (c) => {
      const key = typeof c === "string" ? c : (c?.name ?? "");
      return key && Object.hasOwn(CATEGORY_ICONS, key)
        ? { glyph: CATEGORY_ICONS[key], isFallback: false }
        : { glyph: Fallback, isFallback: true };
    },
  };
});

// Mirrors GET /categories → [{ id, name }]. First 6 names match POPULAR
// (CategorySelector.jsx:31-38); 7-8 are "rest" (Leaf fallback, search-only).
const CATEGORIES = [
  { id: 1, name: "חלב וגבינות", slug: "dairy" },
  { id: 2, name: "לחמים ואפייה", slug: "bread" },
  { id: 3, name: "בשר", slug: "meat" },
  { id: 4, name: "שמנים", slug: "oil" },
  { id: 5, name: "ירקות", slug: "veg" },
  { id: 6, name: "סבונים טבעיים", slug: "care" },
  { id: 7, name: "דבש", slug: "honey" },
  { id: 8, name: "תבלינים" },
];

function setup(overrides = {}) {
  const onChange = vi.fn();
  const onRequestCategory = vi.fn();
  const utils = render(
    <CategorySelector
      categories={CATEGORIES}
      selectedIds={overrides.selectedIds ?? []}
      onChange={onChange}
      onRequestCategory={onRequestCategory}
    />,
  );
  const searchbox = () => screen.getByRole("searchbox");
  const cardFor = (name) => screen.getByText(name).closest("button");
  return { onChange, onRequestCategory, searchbox, cardFor, ...utils };
}

describe("CategorySelector (MEH-830 characterization)", () => {
  it("rest state shows the popular-6 only; rest categories hidden behind show-more", () => {
    setup();
    expect(screen.getByText("חלב וגבינות")).toBeInTheDocument();
    expect(screen.getByText("סבונים טבעיים")).toBeInTheDocument();
    // "דבש"/"תבלינים" are non-popular → not rendered until search/expand
    expect(screen.queryByText("דבש")).not.toBeInTheDocument();
    expect(screen.queryByText("תבלינים")).not.toBeInTheDocument();
  });

  it("clicking a card calls onChange(id) — the submit-payload contribution", () => {
    const { onChange, cardFor } = setup();
    fireEvent.click(cardFor("שמנים"));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(4); // id of "שמנים"
  });

  it("selectedIds drives aria-pressed; empty selection presses nothing", () => {
    const { cardFor } = setup({ selectedIds: [2] });
    expect(cardFor("לחמים ואפייה")).toHaveAttribute("aria-pressed", "true");
    expect(cardFor("חלב וגבינות")).toHaveAttribute("aria-pressed", "false");
  });

  it("deselect-all (selectedIds=[]) → no card is pressed", () => {
    const { cardFor } = setup({ selectedIds: [] });
    // Every visible fixture card must expose its unselected state; filtering
    // on the attribute under test would hide a card missing the attribute.
    const popularCount = 6;
    for (const { name } of CATEGORIES.slice(0, popularCount)) {
      expect(cardFor(name), name).toHaveAttribute("aria-pressed", "false");
    }
  });

  it("search filters: matched category surfaces; non-matches stay rendered but dimmed", () => {
    const { searchbox, cardFor } = setup();
    fireEvent.change(searchbox(), { target: { value: "דבש" } });
    // "דבש" (a rest category) now matches and is shown, un-dimmed
    const honey = cardFor("דבש");
    expect(honey).toBeInTheDocument();
    expect(honey.className).not.toContain("opacity-[.32]");
    // a non-matching popular card is still rendered, but dimmed (not removed)
    expect(cardFor("שמנים").className).toContain("opacity-[.32]");
  });

  it("search with no match → no-results CTA; clicking it calls onRequestCategory", () => {
    const { searchbox, onRequestCategory } = setup();
    fireEvent.change(searchbox(), { target: { value: "zzzzzz" } });
    // grid is replaced by the no_results prompt + CTA button
    const cta = screen.getByRole("button", { name: /no_results_cta/ });
    fireEvent.click(cta);
    expect(onRequestCategory).toHaveBeenCalledTimes(1);
  });

  it("show-more expands the rest categories into the grid", () => {
    setup();
    const showMore = screen.getByRole("button", { name: /show_more/ });
    fireEvent.click(showMore);
    expect(screen.getByText("דבש")).toBeInTheDocument();
    expect(screen.getByText("תבלינים")).toBeInTheDocument();
  });
});
