import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import ProgressBar from "@/components/ui/ProgressBar";

const draw = (props) => render(<ProgressBar testId="bar" fillTestId="fill" {...props} />);
const width = () => screen.getByTestId("fill").style.width;

describe("ui/ProgressBar", () => {
  it("has one look: 8px, round, on the line colour", () => {
    draw({ value: 40 });
    expect(screen.getByTestId("bar")).toHaveClass("block", "h-2", "rounded-full", "bg-border", "overflow-hidden");
    expect(screen.getByTestId("fill")).toHaveClass("bg-primary", "motion-safe:transition-[width]");
  });

  it.each([
    [0, 100, "0%"],
    [57, 100, "57%"],
    [100, 100, "100%"],
    [3, 12, "25%"],
    [140, 100, "100%"],
    [-5, 100, "0%"],
    [Number.NaN, 100, "0%"],
    [4, 0, "0%"],
  ])("value %s of %s fills %s", (value, max, expected) => {
    draw({ value, max });
    expect(width()).toBe(expected);
  });

  it.each([
    ["accent", ["bg-current", "text-accent"]],
    ["quiet", ["bg-primary/40"]],
  ])("tone %s", (tone, classes) => {
    draw({ value: 10, tone });
    expect(screen.getByTestId("fill")).toHaveClass(...classes);
  });

  it("with a label it is a named progressbar with its values, clamped", () => {
    draw({ value: 9, max: 5, label: "הצטרפו" });
    const bar = screen.getByRole("progressbar", { name: "הצטרפו" });
    expect(bar).toHaveAttribute("aria-valuenow", "5");
    expect(bar).toHaveAttribute("aria-valuemin", "0");
    expect(bar).toHaveAttribute("aria-valuemax", "5");
  });

  it("without a label it is hidden from screen readers", () => {
    draw({ value: 9 });
    expect(screen.queryByRole("progressbar", { hidden: true })).toBeNull();
    expect(screen.getByTestId("bar")).toHaveAttribute("aria-hidden", "true");
  });

  it("className places it", () => {
    draw({ value: 1, className: "mt-3 max-w-md" });
    expect(screen.getByTestId("bar")).toHaveClass("mt-3", "max-w-md", "h-2");
  });
});
