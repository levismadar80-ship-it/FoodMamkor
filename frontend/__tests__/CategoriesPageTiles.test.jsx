// /categories is ONE grid (Sapir 23/12/2026): no heading per department, so a
// department with one category cannot leave a half-empty row. The real page is
// rendered; only the reads and the translations are stubbed.
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchLandingCategories = vi.fn();
const categoryTotals = vi.fn();
vi.mock("@/lib/landing-listing", () => ({
  fetchLandingCategories: () => fetchLandingCategories(),
  categoryTotals: () => categoryTotals(),
  landingMetadata: vi.fn(),
}));
vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async () => {
    const t = (key, params) => (params ? `${key}:${params.count}` : key);
    t.has = () => false;
    return t;
  },
}));
vi.mock("@/lib/use-intent-prefetch", () => ({ useIntentPrefetch: () => () => ({}) }));
vi.mock("@/components/Breadcrumb", () => ({ default: () => null }));
vi.mock("@/components/ui/BackLink", () => ({ default: ({ href }) => <span data-testid="back-link" data-href={href} /> }));

import CategoriesPage from "@/app/[locale]/categories/page";

const CATEGORIES = [
  { id: 1, name: "בשר", slug: "meat" },
  { id: 4, name: "לחמים ואפייה", slug: "bread" },
  { id: 5, name: "שמן זית", slug: "oil" },
  { id: 6, name: "ירקות", slug: "veg" },
  { id: 17, name: "דבש", slug: "honey" },
];

async function renderPage(totals) {
  fetchLandingCategories.mockResolvedValue(CATEGORIES);
  categoryTotals.mockResolvedValue(totals);
  render(await CategoriesPage({ params: Promise.resolve({ locale: "he" }) }));
}

const hrefs = () => screen.getAllByTestId("categories-tile").map((el) => el.dataset.href);

describe("/categories", () => {
  beforeEach(() => vi.clearAllMocks());

  it("many: every category is in the same list, and the page title is the only heading", async () => {
    await renderPage({ 1: 3, 4: 14, 5: 2, 6: 2, 17: 3 });
    expect(screen.getAllByRole("list")).toHaveLength(1);
    expect(within(screen.getByRole("list")).getAllByRole("listitem")).toHaveLength(5);
    expect(screen.getAllByRole("heading").map((h) => h.tagName)).toEqual(["H1"]);
  });

  it("keeps the department order, the fullest first inside one", async () => {
    await renderPage({ 1: 3, 4: 14, 5: 2, 6: 2, 17: 3 });
    expect(hrefs()).toEqual([
      "/producers?category=1",
      "/producers?category=6",
      "/producers/bread",
      "/producers?category=17",
      "/producers?category=5",
    ]);
    expect(screen.getAllByTestId("categories-tile-count")[2].textContent).toBe("count:14");
  });

  it("one: a single tile", async () => {
    await renderPage({ 6: 1 });
    expect(hrefs()).toEqual(["/producers?category=6"]);
    expect(screen.queryByTestId("back-link")).toBeNull(); // MEH-4821: no second way out beside the tiles
  });

  it("none: the empty line, and no list", async () => {
    await renderPage({});
    expect(screen.getByTestId("categories-empty")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.getByTestId("back-link")).toHaveAttribute("data-href", "/producers");
  });
});
