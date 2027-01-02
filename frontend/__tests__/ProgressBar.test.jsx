/**
 * Module:   ProgressBar.test
 * Purpose:  The shared bar never draws less than nothing or more than full, and
 *           is announced only when it is given a label of its own (MEH-4821).
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ProgressBar from "@/components/ui/ProgressBar";

describe("ProgressBar", () => {
  it.each([
    [0, 0],
    [0.4, 0.4],
    [1, 1],
    [1.7, 1],
    [-1, 0],
    [Number.NaN, 0],
  ])("share %s is drawn as %s", (share, drawn) => {
    render(<ProgressBar share={share} fillTestId="fill" />);
    expect(screen.getByTestId("fill").style.transform).toBe(`scaleX(${drawn})`);
  });

  it("is hidden from a screen reader without a label", () => {
    render(<ProgressBar share={0.5} testId="bar" />);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByTestId("bar")).toHaveAttribute("aria-hidden", "true");
  });

  it("with a label it says how far it is", () => {
    render(<ProgressBar share={0.335} label="כמה מהעמוד מלא" />);
    expect(screen.getByRole("progressbar", { name: "כמה מהעמוד מלא" })).toHaveAttribute("aria-valuenow", "34");
  });
});
