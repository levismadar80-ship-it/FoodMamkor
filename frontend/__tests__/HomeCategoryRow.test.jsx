import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { HomeCategoryGrid } from "@/app/[locale]/home/HomeCategoryGrid";
import { categoryCounts, categoryTileHref, categoryTiles, GROUP_PHOTO } from "@/lib/home-categories";
import { REGION_PAGE_MIN } from "@/lib/region-pages";
import { categoryGroupRow } from "@/lib/map-chips";
import { useScrolledPast } from "@/lib/use-scrolled-past";

// Sapir 11/12 («כמו wolt»): home had two category rows with two sets
// («בשר» beside «בשר ודגים»). Now one tile per department group of the chip
// row, and the chips appear in the sticky bar only once the tiles have
// scrolled away. MEH-3080 (Sapir 12/12): a tile OPENS its category page again
// (it filtered in place for a day); the sticky chips keep filtering in place.

vi.mock("next-intl", () => ({ useTranslations: () => Object.assign((k) => k, { has: () => false }) }));
const track = vi.fn();
vi.mock("@/lib/analytics", () => ({ trackEvent: (...a) => track(...a) }));
const prefetch = vi.fn();
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, prefetch: _p, ...p }) => <a href={href} {...p}>{children}</a>,
  useRouter: () => ({ prefetch, push: vi.fn(), replace: vi.fn() }),
}));

const DB = [
  { id: 1, slug: "meat" }, { id: 2, slug: "fish" }, { id: 3, slug: "veg" },
  { id: 4, slug: "fruit" }, { id: 5, slug: "dairy" }, { id: 6, slug: "bread" },
  { id: 7, slug: "oil" }, { id: 8, slug: "care" },
];
const row = categoryGroupRow(DB, DB, {});
const chips = [{ key: "all", label: "הכל" }, ...row.map((g) => ({ key: g.key, label: `name-${g.key}` }))];

describe("categoryTiles — the tiles are the chip row's groups", () => {
  it("one tile per group, in the chip row's order, with the chip's name", () => {
    const tiles = categoryTiles(row, chips);
    expect(tiles.map((t) => t.key)).toEqual(row.map((g) => g.key));
    expect(tiles.map((t) => t.label)).toEqual(row.map((g) => `name-${g.key}`));
    // fish is folded into meat: no separate «בשר» and «דגים» tiles.
    expect(tiles.map((t) => t.key)).not.toContain("2");
  });

  it("every group tile has a photo", () => {
    for (const t of categoryTiles(row, chips)) expect(t.image).toBe(GROUP_PHOTO[t.key]);
  });

  it("a category no group claims keeps its own tile, with no photo if it has none", () => {
    const loose = { id: 99, slug: "mystery" };
    const r = categoryGroupRow([...DB, loose], [...DB, loose], {});
    const tile = categoryTiles(r, chips).find((t) => t.key === "99");
    expect(tile).toBeDefined();
    expect(tile.image).toBeNull();
  });

  it("no categories → no tiles", () => {
    expect(categoryTiles(categoryGroupRow([], [], {}), [])).toEqual([]);
  });
});

describe("categoryCounts — businesses per category over the unfiltered list", () => {
  it("counts a business once per category, and in each of its categories", () => {
    const counts = categoryCounts([
      { categories: [{ id: 1 }, { id: 2 }] },
      { categories: [{ id: 1 }, { id: 1 }] }, // a duplicate row counts once
      { categories: [] },
      { categories: [{ id: null }] },
      {},
      null,
    ]);
    expect(counts).toEqual({ 1: 2, 2: 1 });
  });

  it("no list → null (no counts, so every tile takes the list form)", () => {
    expect(categoryCounts(null)).toBeNull();
    expect(categoryCounts(undefined)).toBeNull();
  });
});

describe("categoryTileHref — a tile opens its category page, never a 404", () => {
  const meat = row.find((g) => g.key === "meat"); // meat + fish
  const dairy = row.find((g) => g.key === "dairy");
  const whole = (counts) => ({ counts, complete: true });

  it("one category with businesses, at the threshold → the clean page", () => {
    expect(categoryTileHref(dairy, { categories: DB, tally: whole({ 5: REGION_PAGE_MIN }) })).toBe("/producers/dairy");
  });

  it("one category under the threshold → the always-200 list form", () => {
    expect(categoryTileHref(dairy, { categories: DB, tally: whole({ 5: REGION_PAGE_MIN - 1 }) })).toBe("/producers?category=5");
  });

  it("no counts at all → the list form (unknown is never a clean link)", () => {
    expect(categoryTileHref(dairy, { categories: DB, tally: null })).toBe("/producers?category=5");
  });

  it("a group whose second category is empty in the WHOLE catalog → the one live category's link", () => {
    expect(categoryTileHref(meat, { categories: DB, tally: whole({ 1: 7, 2: 0 }) })).toBe("/producers/meat");
    expect(categoryTileHref(meat, { categories: DB, tally: whole({ 1: 2 }) })).toBe("/producers?category=1");
  });

  it("the same counts from a PARTIAL list keep the whole group (the empty one may sit past it)", () => {
    expect(categoryTileHref(meat, { categories: DB, tally: { counts: { 1: 7 }, complete: false } })).toBe(
      "/producers?category=1&category=2",
    );
  });

  it("a group with several live categories → /producers with every id (its department chip)", () => {
    expect(categoryTileHref(meat, { categories: DB, tally: whole({ 1: 7, 2: 6 }) })).toBe("/producers?category=1&category=2");
  });

  it("a reserved slug never takes the clean form", () => {
    const group = { ids: ["9"] };
    expect(categoryTileHref(group, { categories: [{ id: 9, slug: "region" }], tally: whole({ 9: 50 }) })).toBe("/producers?category=9");
  });

  it("categoryTiles carries the href and the ids", () => {
    const tiles = categoryTiles(row, chips, { categories: DB, tally: whole({ 5: 9 }) });
    const d = tiles.find((t) => t.key === "dairy");
    expect(d.href).toBe("/producers/dairy");
    expect(d.ids).toEqual(["5"]);
    // No links arg (an older caller) → the list form, still a link.
    expect(categoryTiles(row, chips).find((t) => t.key === "dairy").href).toBe("/producers?category=5");
  });
});

describe("HomeCategoryGrid — tiles open the category page (Sapir 12/12)", () => {
  const tiles = categoryTiles(row, chips, { categories: DB, tally: { counts: { 5: 9 }, complete: true } });

  it("0 tiles renders nothing", () => {
    const { container } = render(<HomeCategoryGrid tiles={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it("1 tile renders one link", () => {
    render(<HomeCategoryGrid tiles={tiles.slice(0, 1)} />);
    expect(screen.getAllByTestId("home-category-card")).toHaveLength(1);
  });

  it("every tile is a link to its tile href; none is a toggle button", () => {
    render(<HomeCategoryGrid tiles={tiles} />);
    const cards = screen.getAllByTestId("home-category-card");
    expect(cards).toHaveLength(tiles.length);
    cards.forEach((c, i) => {
      expect(c.tagName).toBe("A");
      expect(c.getAttribute("href")).toBe(tiles[i].href);
      expect(c.hasAttribute("aria-pressed")).toBe(false);
    });
    expect(screen.getByTestId("home-category-grid").querySelector("button")).toBeNull();
    expect(cards.find((c) => c.dataset.key === "dairy").getAttribute("href")).toBe("/producers/dairy");
  });

  it("a tap sends home_category_filter with the group, its ids and source tile", () => {
    track.mockClear();
    render(<HomeCategoryGrid tiles={tiles} />);
    const meatCard = screen.getAllByTestId("home-category-card").find((c) => c.dataset.key === "meat");
    fireEvent.click(meatCard);
    expect(track).toHaveBeenCalledWith("home_category_filter", { category: ["1", "2"], group: "meat", source: "tile" });
  });

  it("no tile is ringed (a tap leaves the page; there is nothing to mark)", () => {
    render(<HomeCategoryGrid tiles={tiles} />);
    for (const f of screen.getAllByTestId("home-category-image-frame")) expect(f.className).not.toMatch(/ring-/);
  });

  it("a tile with no href renders inert, not a dead link", () => {
    render(<HomeCategoryGrid tiles={[{ ...tiles[0], href: null }]} />);
    const card = screen.getByTestId("home-category-card");
    expect(card.tagName).toBe("DIV");
    expect(card.hasAttribute("href")).toBe(false);
  });

  it("the phone row keeps the focus ring inside its scrollport (pt-1/-mt-1, Sapir 12/12)", () => {
    render(<HomeCategoryGrid tiles={tiles} />);
    const cls = screen.getByTestId("home-category-grid").className.split(/\s+/);
    expect(cls).toEqual(expect.arrayContaining(["overflow-x-auto", "pt-1", "-mt-1", "pb-2", "md:pt-0", "md:mt-0"]));
    for (const c of screen.getAllByTestId("home-category-card")) expect(c.className).toMatch(/(^|\s)focus-ring(\s|$)/);
  });

  it("tiles are unframed rounded squares, one row on desktop", () => {
    render(<HomeCategoryGrid tiles={tiles} />);
    const cls = screen.getByTestId("home-category-grid").className.split(/\s+/);
    expect(cls).toContain("md:grid-cols-6");
    expect(cls).toContain("lg:grid-cols-10");
    for (const f of screen.getAllByTestId("home-category-image-frame")) {
      expect(f.className).toMatch(/(^|\s)aspect-square(\s|$)/);
      expect(f.className).toMatch(/(^|\s)rounded-lg(\s|$)/);
    }
    for (const img of screen.getAllByTestId("home-category-image")) expect(img.getAttribute("alt")).toBe("");
  });
});

describe("useScrolledPast — chips take over only after the tiles scroll away", () => {
  let fire;
  beforeEach(() => {
    global.IntersectionObserver = class {
      constructor(cb) { fire = (e) => cb([e]); }
      observe() {}
      disconnect() {}
    };
  });
  afterEach(() => { delete global.IntersectionObserver; });

  function Probe({ mounted = true }) {
    const [ref, past] = useScrolledPast();
    return (
      <>
        <span data-testid="probe">{past ? "past" : "here"}</span>
        {mounted && <div ref={ref} />}
      </>
    );
  }

  it("sees an element that mounts after the first render (tiles that arrive late)", () => {
    const { rerender } = render(<Probe mounted={false} />);
    fire = undefined;
    rerender(<Probe mounted />);
    expect(typeof fire).toBe("function");
    act(() => fire({ isIntersecting: false, boundingClientRect: { bottom: 40 }, rootBounds: { top: 82 } }));
    expect(screen.getByTestId("probe").textContent).toBe("past");
  });

  it("false on first render, true above the header, false again when back or below", () => {
    render(<Probe />);
    expect(screen.getByTestId("probe").textContent).toBe("here");
    const rootBounds = { top: 82 };
    act(() => fire({ isIntersecting: false, boundingClientRect: { bottom: 40 }, rootBounds }));
    expect(screen.getByTestId("probe").textContent).toBe("past");
    act(() => fire({ isIntersecting: true, boundingClientRect: { bottom: 300 }, rootBounds }));
    expect(screen.getByTestId("probe").textContent).toBe("here");
    // below the viewport is not "past"
    act(() => fire({ isIntersecting: false, boundingClientRect: { bottom: 2000 }, rootBounds }));
    expect(screen.getByTestId("probe").textContent).toBe("here");
  });
});
