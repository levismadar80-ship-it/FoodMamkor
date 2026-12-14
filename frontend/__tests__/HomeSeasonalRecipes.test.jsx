// MEH-4447 — «מתכונים מהעונה» on the home page.
// The gate is the same three as «עכשיו בעונה»: 2 → nothing, 3 → the block.
// Each card links to its recipe under its own business and names that business.
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import HomeSeasonalRecipes from "@/app/[locale]/home/HomeSeasonalRecipes";

vi.mock("next-intl", () => ({
  useTranslations: () => (key, values) =>
    key === "heading" ? "מתכונים מהעונה" : key === "byline" ? `של ${values.business}` : key,
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/image", () => ({ default: (props) => <img alt={props.alt} src={props.src} /> }));

const rows = (n) =>
  Array.from({ length: n }, (_, i) => ({
    id: `r${i}`,
    title: `מתכון ${i}`,
    image_url: null,
    producer_slug: `farm-${i}`,
    producer_name: `משק ${i}`,
  }));

describe("HomeSeasonalRecipes", () => {
  it.each([[null], [[]], [rows(2)]])("renders nothing below three recipes (%#)", (recipes) => {
    const { container } = render(<HomeSeasonalRecipes recipes={recipes} />);
    expect(container.innerHTML).toBe("");
  });

  it("shows the heading and one card per recipe from three", () => {
    render(<HomeSeasonalRecipes recipes={rows(3)} />);
    expect(screen.getByRole("heading", { level: 2, name: "מתכונים מהעונה" })).toBeTruthy();
    const cards = screen.getAllByTestId("recipe-card");
    expect(cards).toHaveLength(3);
    expect(cards[1].getAttribute("href")).toBe("/farm-1/recipes/r1");
    expect(screen.getAllByTestId("recipe-card-byline").map((n) => n.textContent)).toEqual([
      "של משק 0",
      "של משק 1",
      "של משק 2",
    ]);
  });
});
