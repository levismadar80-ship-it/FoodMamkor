import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import ItemInterestCard from "@/components/producer/ItemInterestCard";

// MEH-4623 — hidden until something was opened; products and photos each
// shown only when present, in the order the server sends (most first).
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (k, v) => `${ns ?? ""}.${k}${v ? JSON.stringify(v) : ""}`,
}));
vi.mock("@/components/ui/ProductThumb", () => ({
  default: ({ src, name }) => <img src={src} alt={name} />,
}));

describe("ItemInterestCard", () => {
  it("renders nothing with no opens, a junk payload, or nothing at all", () => {
    expect(render(<ItemInterestCard interest={{ products: [], photos: [] }} />).container.firstChild).toBeNull();
    expect(render(<ItemInterestCard interest="x" />).container.firstChild).toBeNull();
    expect(render(<ItemInterestCard />).container.firstChild).toBeNull();
  });

  it("one product, no photos: the product list only", () => {
    render(<ItemInterestCard interest={{ products: [{ id: "a", name: "לחם", clicks: 1 }], photos: [] }} />);
    expect(screen.getByTestId("insights-item-interest-products").textContent).toContain("לחם");
    expect(screen.queryByTestId("insights-item-interest-photos")).toBeNull();
  });

  it("many of both, in the order sent", () => {
    render(
      <ItemInterestCard
        interest={{
          products: [
            { id: "a", name: "גבינה", clicks: 9 },
            { id: "b", name: "יוגורט", clicks: 2 },
          ],
          photos: [
            { url: "https://x/1.jpg", clicks: 5 },
            { url: "https://x/2.jpg", clicks: 3 },
          ],
        }}
      />,
    );
    const items = screen.getByTestId("insights-item-interest-products").querySelectorAll("li");
    expect([...items].map((li) => li.textContent)).toEqual([
      expect.stringContaining("גבינה"),
      expect.stringContaining("יוגורט"),
    ]);
    const imgs = screen.getByTestId("insights-item-interest-photos").querySelectorAll("img");
    expect([...imgs].map((i) => i.getAttribute("src"))).toEqual(["https://x/1.jpg", "https://x/2.jpg"]);
  });
});
