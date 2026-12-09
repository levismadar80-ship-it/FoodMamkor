import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { HomeCategoryGrid } from "@/app/[locale]/home/HomeCategoryGrid";
import { CATEGORY_CARDS, matchCategoryId } from "@/lib/home-categories";

// MEH-1080 [T-A] (MEH-1077 DISC-01+03): homepage category cards become real
// <Link>s to /producers?category=<id>, 1:1 card↔DB-category (Sapir-locked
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
  it("every resolved card renders as a real anchor to /producers?category=<id>", () => {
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

  // MEH-2441 (Sapir 27/10): same ten labels; ירקות + לחמים ואפייה lead (the two large tiles).
  it("the 10-card set renders the Sapir-approved labels verbatim, in order", () => {
    render(<HomeCategoryGrid categoryCards={matchCategoryId(CATEGORY_CARDS, DB_CATEGORIES)} />);
    expect(screen.getAllByRole("link").map((a) => a.textContent.trim())).toEqual([
      "ירקות",
      "לחמים ואפייה",
      "בשר",
      "חלב וגבינות",
      "שמנים",
      "סבונים טבעיים",
      "דגים",
      "פירות",
      "יין, בירה ומשקאות",
      "קוסמטיקה טבעית",
    ]);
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
