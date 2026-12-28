/**
 * Module:   StarRow.test.jsx
 * Purpose:  the outline of a partly filled star. The pale outline is nearly the
 *           page's own colour, so the empty side of a 4.7 star vanished and the
 *           star looked cut off.
 * Related:  components/ReviewsSection.jsx (StarRow), lib/color-tokens.js.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import { StarRow } from "@/components/ReviewsSection";
import { COLOR } from "@/lib/color-tokens";

vi.mock("@phosphor-icons/react", async (importOriginal) => ({
  ...(await importOriginal()),
  Star: ({ weight, color }) => <i data-testid="icon-star" data-weight={weight} data-color={color} />,
}));

const outlines = (value) => {
  render(<StarRow value={value} ariaLabel="stars" />);
  return screen
    .getAllByTestId("icon-star")
    .filter((star) => star.dataset.weight === "regular")
    .map((star) => star.dataset.color);
};

describe("StarRow outline", () => {
  it("is gold on a partly filled star and pale on an empty one", () => {
    expect(outlines(3.7)).toEqual([COLOR.accent, COLOR.accent, COLOR.accent, COLOR.accent, COLOR.border]);
  });
});
