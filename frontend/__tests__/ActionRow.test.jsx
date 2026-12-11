import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import ActionRow from "@/components/ui/ActionRow";

// MEH-4606 — a row of actions, all one width: stacked full width on a phone,
// side by side from `sm` with every column as wide as the widest label.
describe("ActionRow", () => {
  it("stacks on a phone and makes equal columns from sm", () => {
    render(<ActionRow data-testid="row"><button type="button">א</button><button type="button">ארוך יותר</button></ActionRow>);
    const cls = screen.getByTestId("row").className.split(" ");
    expect(cls).toEqual(expect.arrayContaining(["grid", "grid-cols-1", "sm:inline-grid", "sm:grid-cols-none", "sm:grid-flow-col", "sm:auto-cols-fr"]));
    expect(screen.getByTestId("row").hasAttribute("data-action-row")).toBe(true);
  });

  it("keeps the caller's extra classes", () => {
    render(<ActionRow data-testid="row" className="mt-2">x</ActionRow>);
    expect(screen.getByTestId("row").className).toContain("mt-2");
  });
});
