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
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, prefetch: vi.fn() }) }));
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
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(push).toHaveBeenCalledWith(`/producers?q=${encodeURIComponent("ירקות")}`);
  });
});
