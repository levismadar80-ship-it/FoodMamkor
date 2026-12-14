import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import { HomeCategoryGrid } from "@/app/[locale]/home/HomeCategoryGrid";
import { categoryTiles, GROUP_PHOTO } from "@/lib/home-categories";
import { categoryGroupRow } from "@/lib/map-chips";
import { useScrolledPast } from "@/lib/use-scrolled-past";
import { trackEvent } from "@/lib/analytics";

vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));

// Sapir 11/12 («כמו wolt»): home had two category rows with two sets
// («בשר» beside «בשר ודגים»). Now one row of photo tiles, one per department
// group of the chip row; a tile opens the category page (ADR-046 row 5, 13/12),
// and the chips appear in the sticky bar once the tiles have scrolled away.

vi.mock("next-intl", () => ({ useTranslations: () => Object.assign((k) => k, { has: () => false }) }));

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

describe("HomeCategoryGrid — a tile opens its category page (ADR-046 row 5)", () => {
  const tiles = categoryTiles(row, chips);

  it("0 tiles renders nothing", () => {
    const { container } = render(<HomeCategoryGrid tiles={[]} activeKeys={new Set()} />);
    expect(container.firstChild).toBeNull();
  });

  it("1 tile renders one link", () => {
    render(<HomeCategoryGrid tiles={tiles.slice(0, 1)} activeKeys={new Set()} />);
    expect(screen.getAllByTestId("home-category-card")).toHaveLength(1);
  });

  it("every tile is a link to /producers with its group's ids, named by its caption", () => {
    render(<HomeCategoryGrid tiles={tiles} activeKeys={new Set()} />);
    const cards = screen.getAllByTestId("home-category-card");
    expect(cards).toHaveLength(tiles.length);
    for (const c of cards) expect(c.tagName).toBe("A");
    // meat folds fish in: one tile, both ids, the query /producers reads.
    const meat = cards[tiles.findIndex((t) => t.key === row.find((g) => g.ids.includes("1"))?.key)];
    expect(new URL(meat.getAttribute("href"), "https://x").searchParams.getAll("category").sort()).toEqual(
      row.find((g) => g.ids.includes("1")).ids.map(String).sort(),
    );
    expect(cards[0].textContent).toContain(tiles[0].label);
  });

  it("records a tile pick with exactly the ids used in its link", () => {
    vi.mocked(trackEvent).mockClear();
    render(<HomeCategoryGrid tiles={tiles} activeKeys={new Set()} />);
    const link = screen.getAllByTestId("home-category-card")[0];
    link.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(link);
    expect(trackEvent).toHaveBeenCalledWith("home_category_filter", {
      category: new URL(link.href).searchParams.getAll("category"),
    });
  });

  it("many tiles: each href carries exactly its own group's ids", () => {
    for (const [i, g] of row.entries()) {
      expect(new URL(tiles[i].href, "https://x").pathname).toBe("/producers");
      expect(new URL(tiles[i].href, "https://x").searchParams.getAll("category")).toEqual(g.ids.map(String));
    }
  });

  it("the lit group (a home ?category= URL) is ringed and is a pressed button that clears it; the rest stay links", () => {
    const onClear = vi.fn();
    render(<HomeCategoryGrid tiles={tiles} activeKeys={new Set([tiles[0].key])} onClear={onClear} />);
    const [first, second] = screen.getAllByTestId("home-category-card");
    expect(first.getAttribute("data-active")).toBe("true");
    expect(second.getAttribute("data-active")).toBe("false");
    expect(first.tagName).toBe("BUTTON");
    expect(first.getAttribute("aria-pressed")).toBe("true");
    expect(second.tagName).toBe("A");
    fireEvent.click(first);
    expect(onClear).toHaveBeenCalledWith(tiles[0].key);
    const [f1, f2] = screen.getAllByTestId("home-category-image-frame");
    expect(f1.className).toMatch(/ring-primary/);
    expect(f2.className).not.toMatch(/ring-primary/);
  });

  it("the phone row leaves room above the tiles, so a lit ring is not cut off (Sapir 12/12)", () => {
    render(<HomeCategoryGrid tiles={tiles} activeKeys={new Set([tiles[0].key])} />);
    const cls = screen.getByTestId("home-category-grid").className.split(/\s+/);
    expect(cls).toContain("overflow-x-auto");
    expect(cls).toContain("pt-1");
  });

  it("tiles are unframed rounded squares, one row on desktop", () => {
    render(<HomeCategoryGrid tiles={tiles} activeKeys={new Set()} />);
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
