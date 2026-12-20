import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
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
    for (const props of [{ interest: { products: [], photos: [] } }, { interest: "x" }, {}]) {
      const { unmount } = render(<ItemInterestCard {...props} />);
      expect(screen.queryByTestId("insights-item-interest")).toBeNull();
      unmount();
    }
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
    const items = within(screen.getByTestId("insights-item-interest-products")).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([
      expect.stringContaining("גבינה"),
      expect.stringContaining("יוגורט"),
    ]);
    const imgs = within(screen.getByTestId("insights-item-interest-photos")).getAllByRole("img");
    expect(imgs.map((img) => img.getAttribute("src"))).toEqual(["https://x/1.jpg", "https://x/2.jpg"]);
  });
});
