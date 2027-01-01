import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import RatingDistribution from "@/components/ui/RatingDistribution";

const widths = (counts) => {
  const { unmount } = render(<RatingDistribution counts={counts} total={9} rowLabel={(n, c) => `${n}: ${c}`} />);
  const all = screen.getAllByTestId("rating-bar-count").map((el) => el.style.width);
  unmount();
  return all;
};

// A fixed width broke a three-digit count over two lines (screen check, 31/12/2026).
describe("RatingDistribution: the count column", () => {
  it("fits the longest count, and is one width in all five rows", () => {
    expect(new Set(widths({ 5: 1204, 4: 230, 1: 2 }))).toEqual(new Set(["4ch"]));
  });
  it("keeps two digits for small, missing and pending counts", () => {
    expect(new Set(widths({ 5: 3 }))).toEqual(new Set(["2ch"]));
    expect(new Set(widths({}))).toEqual(new Set(["2ch"]));
    expect(new Set(widths(null))).toEqual(new Set(["2ch"]));
  });
});
