import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { HomeCategoryGrid } from "@/app/[locale]/home/HomeCategoryGrid";
import { CATEGORY_CARDS, categoryPageSlugs, matchCategoryId } from "@/lib/home-categories";
import { groupOf } from "@/lib/category-taxonomy";
import { REGION_PAGE_MIN } from "@/lib/region-pages";
import { trackEvent } from "@/lib/analytics";

// MEH-1080 [T-A] (MEH-1077 DISC-01+03): homepage category cards become real
// <Link>s (MEH-3080: to /producers/<slug> where that page exists, else
// /producers?category=<id>), 1:1 card↔DB-category (Sapir-locked
// 10-card set). These tests pin: anchor-with-href per resolved card, the
// unresolved-id placeholder (no dead link), and the exact-name matcher that
// structurally kills the old first-match bug.

// MEH-4467: the cards carry a slug only; the shown name is the real
// he.json category_names.<slug>, every other key echoes itself.
vi.mock("next-intl", async () => {
  const he = (await import("@/messages/he.json")).default;
  const name = (k) => (k.startsWith("category_names.") ? he.category_names[k.slice(15)] : undefined);
  const t = (k, v) => name(k) ?? (v?.name ? `${k}:${v.name}` : k);
  return { useTranslations: () => Object.assign(t, { has: (k) => name(k) !== undefined }) };
});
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
vi.mock("@/components/FadeInSection", () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));

// MEH-4467: rows as the API sends them — every one carries its slug.
const DB_CATEGORIES = [
  { id: 1, name: "בשר", slug: "meat" },
  { id: 2, name: "דגים", slug: "fish" },
  { id: 3, name: "חלב וגבינות", slug: "dairy" },
  { id: 5, name: "לחמים ואפייה", slug: "bread" },
  { id: 6, name: "שמנים", slug: "oil" },
  { id: 7, name: "ירקות", slug: "veg" },
  { id: 8, name: "פירות", slug: "fruit" },
  { id: 12, name: "סבונים טבעיים", slug: "care" },
  { id: 13, name: "קוסמטיקה טבעית", slug: "cosmetics" },
  { id: 15, name: "יין, בירה ומשקאות", slug: "drinks" },
];

describe("homepage category cards → links (MEH-1080)", () => {
  it("with no live category pages, every resolved card links to /producers?category=<id>", () => {
    const cards = matchCategoryId(CATEGORY_CARDS, DB_CATEGORIES);
    render(<HomeCategoryGrid categoryCards={cards} />);
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(10);
    const meat = links.find((a) => a.textContent.includes("בשר"));
    expect(meat).toHaveAttribute("href", "/producers?category=1");
    const fish = links.find((a) => a.textContent.includes("דגים"));
    expect(fish).toHaveAttribute("href", "/producers?category=2");
  });

  it("a card whose category id is unresolved renders without a link (no dead href)", () => {
    const cards = matchCategoryId(CATEGORY_CARDS, DB_CATEGORIES.slice(0, 3));
    render(<HomeCategoryGrid categoryCards={cards} />);
    // only the 3 resolvable cards become anchors; the rest render as inert cards
    expect(screen.getAllByRole("link")).toHaveLength(3);
    expect(screen.getByText("פירות")).toBeInTheDocument(); // still visible, just not a link
  });

  it("matchCategoryId is exact-slug — the old first-match bug is structurally gone", () => {
    const cards = matchCategoryId(CATEGORY_CARDS, DB_CATEGORIES);
    const bySlug = Object.fromEntries(cards.map((c) => [c.slug, c.categoryId]));
    expect(bySlug.meat).toBe(1);
    expect(bySlug.fish).toBe(2); // previously swallowed by the "בשר, עוף ודגים" first-match
    // every card maps to exactly one distinct category
    const ids = cards.map((c) => c.categoryId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  // MEH-2441 (Sapir 27/10): same ten labels; ירקות + לחמים ואפייה lead.
  // MEH-3080 (improvement 9, 11/12): the two non-food cards close the rail.
  it("the 10-card set renders the Sapir-approved labels verbatim, food first", () => {
    render(<HomeCategoryGrid categoryCards={matchCategoryId(CATEGORY_CARDS, DB_CATEGORIES)} />);
    expect(screen.getAllByRole("link").map((a) => a.textContent.trim())).toEqual([
      "ירקות",
      "לחמים ואפייה",
      "בשר",
      "חלב וגבינות",
      "שמנים",
      "דגים",
      "פירות",
      "יין, בירה ומשקאות",
      "סבונים טבעיים",
      "קוסמטיקה טבעית",
    ]);
  });

  it("MEH-3080: every non-food card (the taxonomy's care group) comes after every food card", () => {
    const care = CATEGORY_CARDS.map((c) => groupOf(c.slug) === "care");
    expect(care.filter(Boolean).length).toBeGreaterThan(0); // control: the rail has non-food cards
    const firstCare = care.indexOf(true);
    expect(care.slice(firstCare).every(Boolean)).toBe(true);
    expect(care.slice(0, 4)).toEqual([false, false, false, false]);
  });

  it("MEH-4467: a card resolves by slug, so a renamed DB row keeps its card", () => {
    const cream = CATEGORY_CARDS.find((c) => c.key === "cream");
    const [renamed] = matchCategoryId([cream], [{ id: 13, name: "שם חדש", slug: "cosmetics" }]);
    expect(renamed.categoryId).toBe(13);
    // a name alone no longer matches
    const [byName] = matchCategoryId([cream], [{ id: 14, name: "קוסמטיקה טבעית" }]);
    expect(byName.categoryId).toBeNull();
  });
});

// MEH-3080 (improvement 7, 11/12): a tile goes to the clean category page
// /producers/<slug> (MEH-4406) where that page exists, and keeps the query
// form where it does not (that page 404s under REGION_PAGE_MIN businesses).
describe("homepage category cards → clean category pages (MEH-3080)", () => {
  const withCategories = (ids) => ({ categories: ids.map((id) => ({ id, slug: "ignored" })) });
  const catalog = (counts) =>
    Object.entries(counts).flatMap(([id, n]) => Array.from({ length: n }, () => withCategories([Number(id)])));

  it("a card whose slug has a page links to /producers/<slug>; the others keep the query form", () => {
    const cards = matchCategoryId(CATEGORY_CARDS, DB_CATEGORIES, ["bread", "oil"]);
    render(<HomeCategoryGrid categoryCards={cards} />);
    const href = (name) => screen.getAllByRole("link").find((a) => a.textContent.trim() === name).getAttribute("href");
    expect(href("לחמים ואפייה")).toBe("/producers/bread");
    expect(href("שמנים")).toBe("/producers/oil");
    expect(href("בשר")).toBe("/producers?category=1");
  });

  it("a page slug whose category is absent still renders no link", () => {
    const cards = matchCategoryId(CATEGORY_CARDS, DB_CATEGORIES.slice(0, 1), ["bread"]);
    expect(cards.find((c) => c.slug === "bread").href).toBeNull();
  });

  it("categoryPageSlugs: 0 / under / at the threshold, and each business counts once per category", () => {
    const cats = [
      { id: 5, slug: "bread" },
      { id: 6, slug: "oil" },
      { id: 7, slug: "veg" },
    ];
    expect(categoryPageSlugs([], cats)).toEqual([]);
    // at the threshold → a page; one under → none
    expect(categoryPageSlugs(catalog({ 5: REGION_PAGE_MIN, 6: REGION_PAGE_MIN - 1 }), cats)).toEqual(["bread"]);
    // a business listing oil twice is one oil business: MIN - 2 + 1 stays under
    const rows = catalog({ 6: REGION_PAGE_MIN - 2 });
    rows.push({ categories: [{ id: 6 }, { id: 6 }] });
    expect(categoryPageSlugs(rows, cats)).toEqual([]);
    rows.push({ categories: [{ id: 6 }] });
    expect(categoryPageSlugs(rows, cats)).toEqual(["oil"]);
  });

  it("categoryPageSlugs: no list → null (every card keeps the query form); reserved slugs never get a page", () => {
    expect(categoryPageSlugs(null, [])).toBeNull();
    expect(categoryPageSlugs([], null)).toBeNull();
    const reserved = [{ id: 9, slug: "region" }];
    expect(categoryPageSlugs(catalog({ 9: REGION_PAGE_MIN }), reserved)).toEqual([]);
  });

  it("a tap sends home_category_filter with source tile, the event the chip row sent", () => {
    render(<HomeCategoryGrid categoryCards={matchCategoryId(CATEGORY_CARDS, DB_CATEGORIES, ["bread"])} />);
    fireEvent.click(screen.getAllByRole("link").find((a) => a.textContent.trim() === "לחמים ואפייה"));
    expect(trackEvent).toHaveBeenLastCalledWith("home_category_filter", {
      category: ["5"],
      slug: "bread",
      source: "tile",
    });
  });
});
