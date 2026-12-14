import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { HomeCategoryGrid } from "@/app/[locale]/home/HomeCategoryGrid";
import { categoryTiles, GROUP_PHOTO } from "@/lib/home-categories";
import { categoryGroupRow } from "@/lib/map-chips";
import { useScrolledPast } from "@/lib/use-scrolled-past";

// Sapir 11/12 («כמו wolt»): home had two category rows with two sets
// («בשר» beside «בשר ודגים»). Now the photo tiles ARE the filter, one tile per
// department group of the chip row, and the chips appear in the sticky bar only
// once the tiles have scrolled away.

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

describe("HomeCategoryGrid — tiles filter in place", () => {
  const tiles = categoryTiles(row, chips);

  it("0 tiles renders nothing", () => {
    const { container } = render(<HomeCategoryGrid tiles={[]} activeKeys={new Set()} onSelect={() => {}} />);
    expect(container.firstChild).toBeNull();
  });

  it("1 tile renders one button", () => {
    render(<HomeCategoryGrid tiles={tiles.slice(0, 1)} activeKeys={new Set()} onSelect={() => {}} />);
    expect(screen.getAllByTestId("home-category-card")).toHaveLength(1);
  });

  it("a tap calls onSelect with the group key; no link away", () => {
    const onSelect = vi.fn();
    render(<HomeCategoryGrid tiles={tiles} activeKeys={new Set()} onSelect={onSelect} />);
    const cards = screen.getAllByTestId("home-category-card");
    expect(cards).toHaveLength(tiles.length);
    for (const c of cards) expect(c.tagName).toBe("BUTTON");
    fireEvent.click(cards[1]);
    expect(onSelect).toHaveBeenCalledWith(tiles[1].key);
  });

  it("the lit group is aria-pressed and ringed; the rest are not", () => {
    render(<HomeCategoryGrid tiles={tiles} activeKeys={new Set([tiles[0].key])} onSelect={() => {}} />);
    const [first, second] = screen.getAllByTestId("home-category-card");
    expect(first.getAttribute("aria-pressed")).toBe("true");
    expect(second.getAttribute("aria-pressed")).toBe("false");
    const [f1, f2] = screen.getAllByTestId("home-category-image-frame");
    expect(f1.className).toMatch(/ring-primary/);
    expect(f2.className).not.toMatch(/ring-primary/);
  });

  it("keeps the full category name available when a two-line caption is bounded", () => {
    const label = "מאפים וקינוחים ומאכלים מקומיים מיוחדים במיוחד";
    render(<HomeCategoryGrid tiles={[{ ...tiles[0], label }]} activeKeys={new Set()} onSelect={() => {}} />);
    expect(screen.getByRole("button", { name: label }).className).toContain("w-[max(76px,4.75rem)]");
    const caption = screen.getByTestId("home-category-caption");
    expect(caption.getAttribute("title")).toBe(label);
    expect(caption.firstElementChild.classList.contains("line-clamp-2")).toBe(true);
  });

  it("tiles are unframed rounded squares, one row on desktop", () => {
    render(<HomeCategoryGrid tiles={tiles} activeKeys={new Set()} onSelect={() => {}} />);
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
