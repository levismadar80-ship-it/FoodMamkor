import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import PhotoCount from "@/components/ui/PhotoCount";

describe("ui/PhotoCount", () => {
  it.each([0, 1])("draws nothing for %s photos", (total) => {
    const { container } = render(<PhotoCount current={1} total={total} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("has one look, and the fraction has its own direction", () => {
    render(<PhotoCount current={2} total={5} testId="c" className="absolute end-4 bottom-14" />);
    const chip = screen.getByTestId("c");
    expect(chip).toHaveClass("bg-black/55", "text-white", "rounded-full", "numeric", "pointer-events-none", "end-4", "bottom-14");
    expect(screen.getByText("2/5")).toHaveAttribute("dir", "ltr");
    expect(chip).not.toHaveAttribute("aria-live");
    expect(chip).not.toHaveAttribute("role");
  });

  it("a label names it", () => {
    render(<PhotoCount current={5} total={5} label="תמונה 5 מתוך 5" />);
    expect(screen.getByRole("img", { name: "תמונה 5 מתוך 5" })).toHaveTextContent("5/5");
  });

  it("live announces each change", () => {
    const { rerender } = render(<PhotoCount current={1} total={3} label="1 מתוך 3" live />);
    const chip = screen.getByRole("status", { name: "1 מתוך 3" });
    expect(chip).toHaveAttribute("aria-live", "polite");
    rerender(<PhotoCount current={2} total={3} label="2 מתוך 3" live />);
    expect(screen.getByRole("status", { name: "2 מתוך 3" })).toHaveTextContent("2/3");
  });
});
