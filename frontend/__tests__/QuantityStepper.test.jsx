// @vitest-environment jsdom
/**
 * MEH-4821 — public/QuantityStepper, the one − n + of the site: a labelled group,
 * «−» then the number then «+», a press calls its handler, a button that is
 * off does not; `keepFocus` marks it aria-disabled instead of disabled, so
 * focus stays on it (the recipe's servings).
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import QuantityStepper from "@/components/public/QuantityStepper";

/** @param {{ keepFocus?: boolean, lessOff?: boolean, moreOff?: boolean }} opts */
function draw({ keepFocus = false, lessOff = false, moreOff = false } = {}) {
  const less = vi.fn();
  const more = vi.fn();
  render(
    <QuantityStepper
      value={3}
      label="חלה"
      testId="stepper"
      valueTestId="value"
      keepFocus={keepFocus}
      less={{ label: "אחת פחות", onPress: less, disabled: lessOff, testId: "less" }}
      more={{ label: "עוד אחת", onPress: more, disabled: moreOff, testId: "more" }}
    />,
  );
  return { less, more };
}

describe("QuantityStepper", () => {
  it("is a group named by its label, with − first, the number, then +", () => {
    draw();
    const group = screen.getByRole("group", { name: "חלה" });
    const buttons = within(group).getAllByRole("button");
    expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual(["אחת פחות", "עוד אחת"]);
    expect(screen.getByTestId("value").textContent).toBe("3");
    expect(screen.getByTestId("value").getAttribute("aria-live")).toBe("polite");
  });

  it("calls the handler of the pressed button", () => {
    const { less, more } = draw();
    fireEvent.click(screen.getByTestId("less"));
    fireEvent.click(screen.getByTestId("more"));
    expect(less).toHaveBeenCalledTimes(1);
    expect(more).toHaveBeenCalledTimes(1);
  });

  it.each([
    [false, "disabled"],
    [true, "aria-disabled"],
  ])("keepFocus=%s: an off button is %s and does nothing", (keepFocus, attr) => {
    const { more } = draw({ keepFocus, moreOff: true });
    const button = screen.getByTestId("more");
    expect(button.hasAttribute("disabled")).toBe(attr === "disabled");
    expect(button.getAttribute("aria-disabled") === "true").toBe(attr === "aria-disabled");
    fireEvent.click(button);
    expect(more).not.toHaveBeenCalled();
  });
});
