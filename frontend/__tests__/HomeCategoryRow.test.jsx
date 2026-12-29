import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent, within } from "@testing-library/react";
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

vi.mock("@/i18n/navigation", () => ({
  // eslint-disable-next-line design-system/no-html-anchor -- a test double of the router Link
  Link: ({ href, children, prefetch, onNavigate, ...rest }) => <a href={href} {...rest}>{children}</a>,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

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

  it("does not duplicate an uncategorized tile when the same source id repeats", () => {
    const loose = { id: 99, slug: "mystery" };
    const r = categoryGroupRow([...DB, loose], [...DB, loose, { ...loose, id: "99" }], {});
    expect(r.filter((g) => g.key === "99")).toHaveLength(1);
  });

  it("no categories → no tiles", () => {
    expect(categoryTiles(categoryGroupRow([], [], {}), [])).toEqual([]);
  });
});

describe("HomeCategoryGrid — tiles for category results", () => {
  const tiles = categoryTiles(row, chips);

  it("0 tiles renders nothing", () => {
    const { container } = render(<HomeCategoryGrid tiles={[]} activeKeys={new Set()} hrefFor={(key) => `/producers?category=${key}`} />);
    expect(container.firstChild).toBeNull();
  });

  it("1 tile renders one link", () => {
    render(<HomeCategoryGrid tiles={tiles.slice(0, 1)} activeKeys={new Set()} hrefFor={(key) => `/producers?category=${key}`} />);
    expect(screen.getAllByTestId("home-category-card")).toHaveLength(1);
  });

  it("links each photo to its category results", () => {
    render(<HomeCategoryGrid tiles={tiles} activeKeys={new Set()} hrefFor={(key) => `/producers?category=${key}`} />);
    const cards = screen.getAllByRole("link");
    expect(cards).toHaveLength(tiles.length);
    expect(cards[1]).toHaveAttribute("href", `/producers?category=${tiles[1].key}`);
  });

  it("an unavailable category photo keeps its link and uses the existing category glyph; a new URL is tried", () => {
    const hrefFor = (key) => `/producers?category=${key}`;
    const props = { tiles: tiles.slice(0, 2), activeKeys: new Set(), hrefFor };
    const { rerender } = render(<HomeCategoryGrid {...props} />);
    const [first, second] = screen.getAllByTestId("home-category-card");
    const photo = within(first).getByTestId("home-category-image");
    fireEvent.error(photo);
    expect(within(first).queryByTestId("home-category-image")).toBeNull();
    expect(within(first).getByTestId("home-category-image-frame")).toHaveClass("aspect-square", "grid");
    expect(first).toHaveAttribute("href", hrefFor(tiles[0].key));
    expect(first).toHaveAccessibleName(tiles[0].label);
    expect(within(second).getByTestId("home-category-image")).toBeInTheDocument();
    rerender(<HomeCategoryGrid {...props} tiles={[{ ...tiles[0], image: tiles[1].image }, tiles[1]]} />);
    expect(within(first).getByTestId("home-category-image")).toBeInTheDocument();
  });

  it("the current home group retains its visual ring", () => {
    render(<HomeCategoryGrid tiles={tiles} activeKeys={new Set([tiles[0].key])} hrefFor={(key) => `/producers?category=${key}`} />);
    const [first, second] = screen.getAllByTestId("home-category-card");
    expect(first.getAttribute("data-category-active")).toBe("true");
    expect(second.getAttribute("data-category-active")).toBeNull();
  });

  it("records a tile pick with its group's ids", () => {
    vi.mocked(trackEvent).mockClear();
    render(<HomeCategoryGrid tiles={tiles} activeKeys={new Set()} hrefFor={(key) => `/producers?category=${key}`} />);
    const link = screen.getAllByTestId("home-category-card")[0];
    link.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(link);
    expect(trackEvent).toHaveBeenCalledWith("home_category_filter", { category: tiles[0].categoryIds });
  });

  it("the lit group (a home ?category= URL) is a pressed button that clears it; the rest stay links (13/12)", () => {
    const onClear = vi.fn();
    render(<HomeCategoryGrid tiles={tiles} activeKeys={new Set([tiles[0].key])} onClear={onClear} hrefFor={(key) => `/producers?category=${key}`} />);
    const [first, second] = screen.getAllByTestId("home-category-card");
    expect(first.tagName).toBe("BUTTON");
    expect(first.getAttribute("aria-pressed")).toBe("true");
    expect(second.tagName).toBe("A");
    fireEvent.click(first);
    expect(onClear).toHaveBeenCalledWith(tiles[0].key);
    const [f1, f2] = screen.getAllByTestId("home-category-image-frame");
    expect(f1.className).toMatch(/ring-primary/);
    expect(f2.className).not.toMatch(/ring-primary/);
  });

  it("the phone shelf leaves room around the tiles, so a lit ring is not cut off (Sapir 12/12)", () => {
    render(<HomeCategoryGrid tiles={tiles} activeKeys={new Set([tiles[0].key])} hrefFor={(key) => `/producers?category=${key}`} />);
    const cls = screen.getByTestId("home-category-shelf").className.split(/\s+/);
    expect(cls).toContain("overflow-x-auto");
    expect(cls).toContain("p-1");
  });

  it("keeps the full category name visible and accessible", () => {
    const label = "מאפים וקינוחים ומאכלים מקומיים מיוחדים במיוחד";
    render(<HomeCategoryGrid tiles={[{ ...tiles[0], label }]} activeKeys={new Set()} hrefFor={(key) => `/producers?category=${key}`} />);
    expect(screen.getByRole("link", { name: label }).className).toContain("min-w-0");
    const caption = screen.getByTestId("home-category-caption");
    expect(caption.getAttribute("title")).toBe(label);
    expect(caption).toHaveTextContent(label);
  });

  it("ends the shelf with the directory tile on every width, with no pill row above it", () => {
    render(<HomeCategoryGrid tiles={[...tiles, { ...tiles[0], key: "extra" }]} activeKeys={new Set()} hrefFor={(key) => `/producers?category=${key}`} />);
    const shelf = screen.getByTestId("home-category-shelf");
    expect(shelf.className).toContain("overflow-x-auto");
    // 15/12 full pass: desktop held «כל הקטגוריות» alone in a row above the tiles.
    expect(shelf.lastElementChild).toBe(screen.getByTestId("home-all-categories-tile"));
    expect(screen.getByTestId("home-all-categories-tile").className).not.toMatch(/(^|\s)md:hidden(\s|$)/);
    expect(screen.queryByTestId("home-category-actions")).toBeNull();
    for (const f of screen.getAllByTestId("home-category-image-frame")) expect(f.className).toContain("aspect-square");
    for (const img of screen.getAllByTestId("home-category-image")) expect(img.getAttribute("alt")).toBe("");
  });

  it("keeps all categories reachable without a horizontal swipe on a short shelf", () => {
    render(<HomeCategoryGrid tiles={tiles} activeKeys={new Set()} hrefFor={(key) => `/producers?category=${key}`} />);
    const trigger = screen.getByTestId("home-all-categories-tile");
    expect(trigger).toBeVisible();
    expect(screen.getByRole("heading", { name: "search.hero.section_categories" })).toHaveClass("sr-only");
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "producers.filters.category_all" })).toBeVisible();
    expect(screen.getAllByTestId("home-category-directory-card")).toHaveLength(tiles.length);
  });

  it("shows six featured cards but includes all catalog groups in the accessible directory", () => {
    const expanded = Array.from({ length: 17 }, (_, i) => ({ ...tiles[i % tiles.length], key: String(i), label: `Category ${i + 1}` }));
    const hrefFor = (key) => `/producers?delivery_city=Haifa&category=${key}`;
    render(<HomeCategoryGrid tiles={expanded} activeKeys={new Set(["16"])} hrefFor={hrefFor} />);
    const trigger = screen.getByTestId("home-all-categories-tile");
    trigger.focus();
    expect(screen.getAllByTestId("home-category-card")).toHaveLength(6);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(trigger);
    const panel = screen.getByRole("dialog", { name: "producers.filters.category_all" });
    expect(panel).toBeVisible();
    expect(screen.getAllByTestId("home-category-directory-card")).toHaveLength(17);
    expect(screen.getByRole("link", { name: "Category 17" })).toHaveAttribute("href", hrefFor("16"));
    expect(screen.getByRole("link", { name: "Category 17" })).toHaveAttribute("data-category-active", "true");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(panel).not.toBeInTheDocument();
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
        {mounted && <div data-testid="scroll-marker" ref={ref} />}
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

  it("rechecks when scrolling jumps past a marker without an observer transition", () => {
    render(<Probe />);
    const marker = screen.getByTestId("scroll-marker");
    const rect = vi.spyOn(marker, "getBoundingClientRect");
    const raf = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
    try {
      for (const [bottom, state, event] of [[-50, "past", "popstate"], [400, "here", "pageshow"], [-40, "past", "scroll"]]) {
        rect.mockReturnValue({ bottom });
        act(() => window.dispatchEvent(new Event(event)));
        act(() => raf.mock.calls.at(-1)[0](0));
        expect(screen.getByTestId("probe").textContent).toBe(state);
      }
    } finally {
      raf.mockRestore();
      rect.mockRestore();
    }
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
