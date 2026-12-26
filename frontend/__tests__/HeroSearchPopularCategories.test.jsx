import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { SWRConfig } from "swr";
import api from "@/lib/api";
import HeroSearch from "@/components/HeroSearch";
import { CATEGORY_CARDS, POPULAR_SEARCH_COUNT, popularSearchCategories } from "@/lib/home-categories";

// Sapir 13/12: the focused, empty search offers five categories under the
// recent searches, in the tile order of lib/home-categories.js, read from
// /categories on the first focus (never from search logs, MEH-3257).
vi.mock("next-intl", () => ({
  useTranslations: () => {
    const fn = (k) => k;
    fn.rich = fn;
    fn.has = () => false;
    return fn;
  },
  useLocale: () => "he",
}));
const push = vi.fn();
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push, prefetch: vi.fn() }),
  Link: ({ href, children, ...rest }) => (
    // eslint-disable-next-line design-system/no-html-anchor -- test stand-in for next-intl's Link
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

// DB rows in a different order from the tiles, plus one with no tile.
const DB = [
  { id: 11, name: "שמנים", slug: "oil" },
  { id: 12, name: "משקאות", slug: "drinks" },
  { id: 13, name: "ירקות", slug: "veg" },
  { id: 14, name: "בשר", slug: "meat" },
  { id: 15, name: "לחמים", slug: "bread" },
  { id: 16, name: "חלב", slug: "dairy" },
  { id: 17, name: "אחר", slug: "other" },
];
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn((url) => Promise.resolve({ data: url === "/categories" ? DB : [] })) },
}));

const RECENT_KEY = "mehamakor_recent_searches";

async function focusEmpty() {
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <HeroSearch placeholder="חיפוש" srLabel="חיפוש" />
    </SWRConfig>,
  );
  expect(vi.mocked(api.get).mock.calls.map((c) => c[0])).not.toContain("/categories");
  fireEvent.focus(screen.getByRole("combobox"));
  return screen.findByRole("listbox");
}

describe("popularSearchCategories", () => {
  it("takes the tile order, skips what the DB lacks, stops at five", () => {
    const got = popularSearchCategories(DB).map((c) => c.slug);
    const want = CATEGORY_CARDS.map((c) => c.slug).filter((s) => DB.some((d) => d.slug === s)).slice(0, POPULAR_SEARCH_COUNT);
    expect(got).toEqual(want);
    expect(got).toEqual(["veg", "bread", "meat", "dairy", "oil"]);
  });
  it("0 categories: nothing", () => {
    expect(popularSearchCategories([])).toEqual([]);
    expect(popularSearchCategories(null)).toEqual([]);
  });
  it("1 matching category: that one", () => {
    expect(popularSearchCategories([{ id: 1, name: "x", slug: "fish" }]).map((c) => c.id)).toEqual([1]);
  });
});

describe("hero search empty dropdown with categories (Sapir 13/12)", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(api.get).mockClear();
    push.mockClear();
  });

  it("no recent searches: the five categories only, asked for on focus", async () => {
    const list = await focusEmpty();
    const categories = await within(list).findByRole("group", { name: "section_categories" });
    const rows = within(categories).getAllByRole("option");
    expect(rows.map((r) => r.textContent)).toEqual(["ירקות", "לחמים", "בשר", "חלב", "שמנים"]);
    expect(within(list).queryByRole("group", { name: "recent_heading" })).toBeNull();
    expect(within(list).getByText("section_categories")).toBeTruthy();
  });

  it("recent searches first, then the categories, one keyboard list", async () => {
    localStorage.setItem(RECENT_KEY, JSON.stringify(["מחמצת"]));
    const list = await focusEmpty();
    await within(list).findAllByTestId("hero-search-popular");
    const options = within(list).getAllByRole("option");
    expect(options).toHaveLength(6);
    expect(within(within(list).getByRole("group", { name: "recent_heading" })).getAllByRole("option")).toHaveLength(1);
    expect(within(within(list).getByRole("group", { name: "section_categories" })).getAllByRole("option")).toHaveLength(5);
    expect(options[0].textContent.replace("×", "")).toBe("מחמצת");
    const input = screen.getByRole("combobox");
    // Nothing is marked on opening, and Enter opens nothing by itself (MEH-4821).
    expect(input).not.toHaveAttribute("aria-activedescendant");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(push).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(push).toHaveBeenCalledWith(`/producers?q=${encodeURIComponent("ירקות")}`);
  });
});

describe("one typed letter (MEH-4821)", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(api.get).mockClear();
    push.mockClear();
  });

  const type = async (text) => {
    await focusEmpty();
    await screen.findAllByTestId("hero-search-popular");
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: text } });
    return input;
  };
  const names = () => screen.queryAllByTestId("hero-search-popular").map((el) => el.textContent);

  it("Enter searches the letter, not the first category", async () => {
    const input = await type("ח");
    expect(input).not.toHaveAttribute("aria-activedescendant");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(push).toHaveBeenCalledExactlyOnceWith(`/producers?q=${encodeURIComponent("ח")}`);
  });

  it("many: only categories with the letter, those that start with it first", async () => {
    await type("ח");
    // «אחר» holds the letter too; «ירקות», «בשר» and «שמנים» do not.
    expect(names()).toEqual(["חלב", "לחמים", "אחר"]);
  });

  it("0 matching: the search row alone", async () => {
    localStorage.setItem(RECENT_KEY, JSON.stringify(["מחמצת"]));
    await type("ג");
    expect(names()).toEqual([]);
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(screen.getByTestId("hero-search-query")).toBeVisible();
  });

  it("1 recent search that starts with it is kept, and the keyboard reaches it", async () => {
    localStorage.setItem(RECENT_KEY, JSON.stringify(["גבינה", "מחמצת"]));
    const input = await type("ג");
    expect(screen.getAllByRole("option")).toHaveLength(2);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(push).toHaveBeenCalledExactlyOnceWith(`/producers?q=${encodeURIComponent("גבינה")}`);
  });

  it("the search row is the way to search the words by touch", async () => {
    await type("ח");
    fireEvent.mouseDown(screen.getByTestId("hero-search-query"));
    expect(push).toHaveBeenCalledExactlyOnceWith(`/producers?q=${encodeURIComponent("ח")}`);
  });

  it("a marked «search for» row that the answer takes away marks no other row", async () => {
    const nothing = { producers: [], categories: [], cities: [], offers: [], products: [], corrected_query: null };
    vi.mocked(api.get).mockImplementation((url) => Promise.resolve({ data: url === "/categories" ? DB : nothing }));
    const input = await type("גגג");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input).toHaveAttribute("aria-activedescendant");
    // The mocked server finds nothing: the row leaves and the categories come.
    await screen.findByTestId("hero-search-no-results-categories");
    expect(input).not.toHaveAttribute("aria-activedescendant");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(push).toHaveBeenCalledExactlyOnceWith(`/producers?q=${encodeURIComponent("גגג")}`);
  });

  it("Delete on the last of two recent searches marks the other one", async () => {
    localStorage.setItem(RECENT_KEY, JSON.stringify(["גבינה", "גלידה"]));
    const input = await type("ג");
    for (let i = 0; i < 3; i += 1) fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Delete" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(push).toHaveBeenCalledExactlyOnceWith(`/producers?q=${encodeURIComponent("גבינה")}`);
  });
});
